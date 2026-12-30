import { randomBytes } from "crypto"

import httpStatus from "http-status"

import { Prisma } from "../../generated/prisma/client.js"
import type { ApplicationStatus } from "../../generated/prisma/enums.js"
import { writeAuditLog } from "../../lib/audit.js"
import { deletePdf, uploadPdf } from "../../lib/cloudinary.js"
import { sendMail } from "../../lib/mailer.js"
import {
  checkOtp,
  createOtp,
  OTP_TTL_SECONDS,
  saveAndSendCode,
  attemptsKey,
} from "../../lib/otp.js"
import { prisma } from "../../lib/prisma.js"
import { redis, redisKey } from "../../lib/redis.js"
import { AppError } from "../../utils/app-error.js"
import { lockLiveRow } from "../../utils/lock-live-row.js"
import type { AuthUser } from "../auth/auth.user.js"
import { findLivePosting, isOpenPosting } from "../job-posting/job-posting.service.js"
import {
  applicationLinkTemplate,
  applyCodeTemplate,
  statusEmailSubject,
  statusEmailTemplate,
} from "./application.emails.js"
import {
  REVIEWABLE_STATUSES,
  type ApplyCodePayload,
  type ApplyPayload,
  type MyApplicationsQuery,
  type PostingApplicationsQuery,
  type UpdateApplicationStatusPayload,
  type VerifyApplyCodePayload,
} from "./application.schema.js"
import { APPLY_TOKEN_TTL_SECONDS, signApplyToken, verifyApplyToken } from "./application.token.js"

const CV_FOLDER = "gridline/cvs"

const postingSummary = {
  select: {
    id: true,
    title: true,
    role: true,
    applicationFee: true,
    zone: { select: { id: true, name: true, code: true } },
  },
} as const

/*
What the applicant sees, in their dashboard and on the status page. statusToken is the link's
secret, so it only goes to the applicant; cvPublicId stays on the server
*/
const applicationSelect = {
  id: true,
  status: true,
  name: true,
  email: true,
  phone: true,
  cvUrl: true,
  statusToken: true,
  createdAt: true,
  updatedAt: true,
  jobPosting: postingSummary,
} as const

const postingNotFound = () => new AppError(httpStatus.NOT_FOUND, "Job posting not found")
const postingClosed = () => new AppError(httpStatus.CONFLICT, "This job posting is closed")
const employeesCantApply = () =>
  new AppError(httpStatus.FORBIDDEN, "Employees can't apply for jobs")

const applyKey = (jobPostingId: string, email: string) => redisKey(`apply:${jobPostingId}:${email}`)

// The open posting, or why it can't be applied for
const findOpenPosting = async (jobPostingId: string) => {
  const posting = await prisma.jobPosting.findFirst({
    where: { id: jobPostingId, deletedAt: null },
    select: { title: true, status: true, deadline: true },
  })

  if (!posting) {
    throw postingNotFound()
  }

  if (!isOpenPosting(posting)) {
    throw postingClosed()
  }

  return posting
}

// Internal moves aren't handled yet (plan step 28), so an active employee's email can't apply
const assertNotEmployee = async (email: string) => {
  const employee = await prisma.employee.findFirst({
    where: { endedAt: null, user: { email } },
    select: { id: true },
  })

  if (employee) {
    throw employeesCantApply()
  }
}

// Sends the status link; a notification, so a failure is only logged
const sendApplicationLink = async (
  application: { name: string; email: string; statusToken: string },
  jobTitle: string,
) => {
  try {
    await sendMail({
      to: application.email,
      subject: `Your application: ${jobTitle}`,
      html: applicationLinkTemplate(application.name, jobTitle, application.statusToken),
    })
  } catch (err) {
    console.error(`Application link email to ${application.email} failed`, err)
  }
}

/*
Step 1 for a visitor: emails a code for this posting. An email that already applied gets its
status link again instead, so a lost link can be recovered the same way
*/
const requestApplyCode = async (jobPostingId: string, { email }: ApplyCodePayload) => {
  const posting = await findOpenPosting(jobPostingId)

  await assertNotEmployee(email)

  const existing = await prisma.application.findUnique({
    where: { jobPostingId_email: { jobPostingId, email } },
    select: { name: true, email: true, statusToken: true },
  })

  if (existing) {
    await sendApplicationLink(existing, posting.title)
    throw new AppError(
      httpStatus.CONFLICT,
      "You already applied for this job; we've emailed you its status link",
    )
  }

  const { otp, otpHash } = createOtp()

  await saveAndSendCode(
    applyKey(jobPostingId, email),
    { otpHash },
    {
      to: email,
      subject: "Your GridLine application code",
      html: applyCodeTemplate(posting.title, otp, OTP_TTL_SECONDS / 60),
    },
    "Couldn't send the code, try again",
  )

  return { email, expiresInSeconds: OTP_TTL_SECONDS }
}

// Step 2: the code proves the email; the token carries that proof to the form for an hour
const verifyApplyCode = async (jobPostingId: string, { email, otp }: VerifyApplyCodePayload) => {
  const key = applyKey(jobPostingId, email)
  const pending = await redis.get<{ otpHash: string }>(key)

  if (!pending) {
    throw new AppError(httpStatus.BAD_REQUEST, "Code expired or not requested, ask for a new one")
  }

  await checkOtp(key, otp, pending.otpHash, "ask for a new one")
  await redis.del(key, attemptsKey(key))

  return {
    email,
    applicationToken: signApplyToken(email, jobPostingId),
    expiresInSeconds: APPLY_TOKEN_TTL_SECONDS,
  }
}

/*
Saves the application. The email is the logged-in user's, or the one a visitor confirmed. Checked
before the upload, so a refused application leaves no file behind; checked again under the
posting's lock, since it may close meanwhile. The CV is deleted again if the row isn't saved
*/
const apply = async (
  user: AuthUser | undefined,
  jobPostingId: string,
  { name, phone, applicationToken }: ApplyPayload,
  cv: Buffer,
) => {
  let email: string

  if (user) {
    if (user.employee) {
      throw employeesCantApply()
    }

    email = user.email
  } else if (applicationToken) {
    email = verifyApplyToken(applicationToken, jobPostingId)
    await assertNotEmployee(email)
  } else {
    throw new AppError(httpStatus.UNAUTHORIZED, "Confirm your email first", [
      { path: "applicationToken", message: "Confirm your email first" },
    ])
  }

  const posting = await findOpenPosting(jobPostingId)

  const existing = await prisma.application.findUnique({
    where: { jobPostingId_email: { jobPostingId, email } },
    select: { id: true },
  })

  if (existing) {
    throw new AppError(httpStatus.CONFLICT, "You already applied for this job")
  }

  let file: Awaited<ReturnType<typeof uploadPdf>>

  try {
    file = await uploadPdf(cv, CV_FOLDER)
  } catch (err) {
    console.error("CV upload failed", err)
    throw new AppError(httpStatus.BAD_GATEWAY, "Couldn't upload your CV; try again")
  }

  let application

  try {
    application = await prisma.$transaction(async (tx) => {
      // Editing the fee or deleting the posting locks it FOR UPDATE, so they wait for this
      if (!(await lockLiveRow(tx, "job_postings", jobPostingId, "SHARE"))) {
        throw postingNotFound()
      }

      const current = await tx.jobPosting.findUniqueOrThrow({
        where: { id: jobPostingId },
        select: { status: true, deadline: true },
      })

      if (!isOpenPosting(current)) {
        throw postingClosed()
      }

      return tx.application.create({
        data: {
          jobPostingId,
          email,
          name,
          phone,
          cvUrl: file.url,
          cvPublicId: file.publicId,
          statusToken: randomBytes(24).toString("base64url"),
        },
        select: applicationSelect,
      })
    })
  } catch (err) {
    await deletePdf(file.publicId).catch((deleteErr: unknown) => {
      console.error("Deleting an unsaved CV failed", file.publicId, deleteErr)
    })

    // Two applications sent at once: the unique index lets one in
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new AppError(httpStatus.CONFLICT, "You already applied for this job")
    }

    throw err
  }

  await sendApplicationLink(application, posting.title)

  return application
}

// The logged-in user's applications: every one made with their email, logged in or not
const getMyApplications = async (user: AuthUser, query: MyApplicationsQuery) => {
  const { page, limit, status, jobPostingId } = query

  const where: Prisma.ApplicationWhereInput = {
    email: user.email,
    ...(status && { status }),
    ...(jobPostingId && { jobPostingId }),
  }

  const [applications, total] = await Promise.all([
    prisma.application.findMany({
      where,
      select: applicationSelect,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.application.count({ where }),
  ])

  return { applications, meta: { page, limit, total } }
}

// The status page: whoever holds the link sees the application
const getApplicationStatus = async (statusToken: string) => {
  const application = await prisma.application.findUnique({
    where: { statusToken },
    select: applicationSelect,
  })

  if (!application) {
    throw new AppError(httpStatus.NOT_FOUND, "Application not found")
  }

  return application
}

// What a reviewer sees: the applicant, and who made the last decision
const reviewSelect = {
  id: true,
  status: true,
  name: true,
  email: true,
  phone: true,
  cvUrl: true,
  createdAt: true,
  updatedAt: true,
  reviewedBy: { select: { id: true, name: true } },
  employee: { select: { id: true, role: true, zoneId: true } },
  jobPosting: {
    select: {
      id: true,
      title: true,
      role: true,
      vacancies: true,
      zone: { select: { id: true, name: true, code: true } },
    },
  },
} as const

// A posting's paid applications, oldest first
const getPostingApplications = async (jobPostingId: string, query: PostingApplicationsQuery) => {
  await findLivePosting(jobPostingId)

  const { page, limit, status } = query

  const where: Prisma.ApplicationWhereInput = {
    jobPostingId,
    status: status ?? { in: [...REVIEWABLE_STATUSES] },
  }

  const [applications, total] = await Promise.all([
    prisma.application.findMany({
      where,
      select: reviewSelect,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.application.count({ where }),
  ])

  return { applications, meta: { page, limit, total } }
}

// Shortlist or reject a submitted application; hire or reject a shortlisted one
const NEXT_STATUSES: Record<ApplicationStatus, ApplicationStatus[]> = {
  PAYMENT_PENDING: [],
  SUBMITTED: ["SHORTLISTED", "REJECTED"],
  SHORTLISTED: ["HIRED", "REJECTED"],
  HIRED: [],
  REJECTED: [],
}

const assertTransition = (from: ApplicationStatus, to: ApplicationStatus) => {
  if (NEXT_STATUSES[from].includes(to)) {
    return
  }

  if (from === "PAYMENT_PENDING") {
    throw new AppError(httpStatus.CONFLICT, "This application's fee isn't paid yet")
  }

  if (from === "HIRED" || from === "REJECTED") {
    throw new AppError(httpStatus.CONFLICT, `This application is already ${from.toLowerCase()}`)
  }

  if (from === to) {
    throw new AppError(httpStatus.CONFLICT, "This application is already shortlisted")
  }

  throw new AppError(httpStatus.CONFLICT, "Shortlist this application before hiring")
}

type LivePosting = Awaited<ReturnType<typeof findLivePosting>>

/*
Creates the hired applicant's Employee, after their application is set to HIRED in the same
transaction. The applicant's account is the user with their email, made now without a password
if there's none; the application's phone fills in a missing one. The posting is locked FOR UPDATE, so hires on it run one at a time against its
vacancies (vacancy edits take the same lock), and the zone too, so two Zone Manager hires for one
zone can't both pass the check. The applicant being hired somewhere else at the same moment is
left to the one-active-employee index. Returns whether the account already existed
*/
const hire = async (
  tx: Prisma.TransactionClient,
  actorId: string,
  applicationId: string,
  applicant: { email: string; name: string; phone: string },
  posting: LivePosting,
) => {
  if (!(await lockLiveRow(tx, "job_postings", posting.id, "UPDATE"))) {
    throw new AppError(httpStatus.NOT_FOUND, "Job posting not found")
  }

  const { vacancies } = await tx.jobPosting.findUniqueOrThrow({
    where: { id: posting.id },
    select: { vacancies: true },
  })
  // Counts this application too, which is already HIRED in this transaction
  const hired = await tx.application.count({
    where: { jobPostingId: posting.id, status: "HIRED" },
  })

  if (hired > vacancies) {
    throw new AppError(
      httpStatus.CONFLICT,
      vacancies === 1 ? "The vacancy is filled" : `All ${vacancies} vacancies are filled`,
    )
  }

  // A posting with applications can't be deleted, and nor can a zone with live postings
  if (!(await lockLiveRow(tx, "zones", posting.zoneId, "UPDATE"))) {
    throw new AppError(httpStatus.NOT_FOUND, "Zone not found")
  }

  if (posting.role === "ZONE_MANAGER") {
    const manager = await tx.employee.findFirst({
      where: { zoneId: posting.zoneId, role: "ZONE_MANAGER", endedAt: null },
      select: { id: true },
    })

    if (manager) {
      throw new AppError(httpStatus.CONFLICT, "This zone already has a Zone Manager")
    }
  }

  const existing = await tx.user.findUnique({
    where: { email: applicant.email },
    select: {
      id: true,
      phone: true,
      employees: { where: { endedAt: null }, select: { id: true } },
    },
  })

  if (existing && existing.employees.length > 0) {
    throw new AppError(httpStatus.CONFLICT, "This applicant is already an employee")
  }

  if (existing && existing.phone === null) {
    await tx.user.update({ where: { id: existing.id }, data: { phone: applicant.phone } })
  }

  // The unique email decides a race with a signup of the same email
  const userId =
    existing?.id ??
    (
      await tx.user.create({
        data: { name: applicant.name, email: applicant.email, phone: applicant.phone },
        select: { id: true },
      })
    ).id

  const created = await tx.employee.create({
    data: { userId, role: posting.role, zoneId: posting.zoneId, applicationId },
    select: { id: true, role: true, zoneId: true },
  })

  await writeAuditLog(tx, {
    actorId,
    action: "EMPLOYEE_HIRED",
    entityType: "EMPLOYEE",
    entityId: created.id,
    after: { userId, role: created.role, zoneId: created.zoneId, applicationId },
  })

  return Boolean(existing)
}

/*
Emails the applicant once the change is committed. A notification: a failure is logged and the
change stands
*/
const sendStatusEmail = async (
  application: Prisma.ApplicationGetPayload<{ select: typeof reviewSelect }> & {
    statusToken: string
  },
  hadAccount: boolean,
) => {
  const { status, name, email, jobPosting, statusToken } = application

  if (status !== "SHORTLISTED" && status !== "REJECTED" && status !== "HIRED") {
    return
  }

  try {
    await sendMail({
      to: email,
      subject: statusEmailSubject(status, jobPosting.title),
      html: statusEmailTemplate(
        {
          name,
          status,
          jobTitle: jobPosting.title,
          zoneName: jobPosting.zone.name,
          statusToken,
          hadAccount,
        },
        email,
      ),
    })
  } catch (err) {
    console.error(`Status email for application ${application.id} failed`, err)
  }
}

/*
Moves an application on. The update only lands if the status is still the one checked, so two
admins acting at once can't both change it
*/
const updateApplicationStatus = async (
  user: AuthUser,
  id: string,
  { status }: UpdateApplicationStatusPayload,
) => {
  const application = await prisma.application.findUnique({
    where: { id },
    select: { status: true, email: true, name: true, phone: true, jobPostingId: true },
  })

  if (!application) {
    throw new AppError(httpStatus.NOT_FOUND, "Application not found")
  }

  const posting = await findLivePosting(application.jobPostingId)

  assertTransition(application.status, status)

  let updated
  let hadAccount = true

  try {
    updated = await prisma.$transaction(async (tx) => {
      // Locks the row; nothing changes if someone else moved it meanwhile
      const { count } = await tx.application.updateMany({
        where: { id, status: application.status },
        data: { status, reviewedById: user.id },
      })

      if (count === 0) {
        throw new AppError(
          httpStatus.CONFLICT,
          "This application was just changed by someone else; refresh and try again",
        )
      }

      if (status === "HIRED") {
        hadAccount = await hire(tx, user.id, id, application, posting)
      }

      await writeAuditLog(tx, {
        actorId: user.id,
        action: "APPLICATION_STATUS_CHANGED",
        entityType: "APPLICATION",
        entityId: id,
        before: { status: application.status },
        after: { status },
      })

      return tx.application.findUniqueOrThrow({
        where: { id },
        select: { ...reviewSelect, statusToken: true },
      })
    })
  } catch (err) {
    // The one-active-employee index: hired through another posting meanwhile
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new AppError(httpStatus.CONFLICT, "This applicant is already an employee")
    }

    throw err
  }

  await sendStatusEmail(updated, hadAccount)

  const { statusToken: _statusToken, ...review } = updated

  return review
}

export const applicationService = {
  requestApplyCode,
  verifyApplyCode,
  apply,
  getMyApplications,
  getApplicationStatus,
  getPostingApplications,
  updateApplicationStatus,
}
