import { env } from "../../config/env.js"
import type { ApplicationStatus } from "../../generated/prisma/enums.js"
import { escapeHtml } from "../../utils/escape-html.js"
import { codeEmail } from "../auth/auth.emails.js"

// Where the applicant follows their application, with or without an account
const statusUrl = (statusToken: string) => `${env.CLIENT_URL}/applications/status/${statusToken}`

const layout = (heading: string, body: string, statusToken: string) => `
<div style="font-family: Arial, sans-serif; max-width: 480px; margin: auto; color: #1f2937">
  <h2 style="margin-bottom: 4px">${heading}</h2>
  ${body}
  <p><a href="${statusUrl(statusToken)}">Open your application</a></p>
  <p style="color: #6b7280; font-size: 13px">Keep this email: the link is how you follow your
  application, logged in or not.</p>
</div>
`

// The code a visitor enters to prove the email they're applying with
export const applyCodeTemplate = (jobTitle: string, otp: string, minutes: number) =>
  codeEmail(
    "Confirm your email",
    `Use this code to apply for <strong>${escapeHtml(jobTitle)}</strong> at GridLine:`,
    otp,
    minutes,
    "If you didn't start an application, ignore this email.",
  )

// Right after applying, and again when someone asks for a code for a job they applied for
export const applicationLinkTemplate = (name: string, jobTitle: string, statusToken: string) =>
  layout(
    "Your application",
    `<p>Hi ${escapeHtml(name)}, your application for <strong>${escapeHtml(jobTitle)}</strong> is
    saved. Pay the application fee from the link below to submit it, if you haven't yet.</p>`,
    statusToken,
  )

type ReviewStatus = Extract<ApplicationStatus, "SHORTLISTED" | "REJECTED" | "HIRED">

type StatusEmail = {
  name: string
  status: ReviewStatus
  jobTitle: string
  zoneName: string
  statusToken: string
  // HIRED only: whether the email already had a GridLine account
  hadAccount?: boolean
}

const SUBJECTS: Record<ReviewStatus, string> = {
  SHORTLISTED: "You're shortlisted",
  REJECTED: "Update on your application",
  HIRED: "You're hired",
}

/*
A hire whose email had an account just logs in. A new one has no password yet: Google works if
the email is a Google account, else the reset flow sets one, with the email filled in
*/
const hiredBody = (job: string, zone: string, hadAccount: boolean, email: string) =>
  hadAccount
    ? `<p>Congratulations: you're hired for <strong>${job}</strong> in ${zone}. Log in to GridLine
      as usual; your dashboard now shows your work.</p>`
    : `<p>Congratulations: you're hired for <strong>${job}</strong> in ${zone}. We've made your
      GridLine account with the email you applied with. To log in, use
      <strong>Continue with Google</strong> if this email is a Google account, or
      <a href="${env.CLIENT_URL}/forgot-password?email=${encodeURIComponent(email)}">set a
      password</a>.</p>`

export const statusEmailSubject = (status: ReviewStatus, jobTitle: string) =>
  `${SUBJECTS[status]}: ${jobTitle}`

// Sent after an admin shortlists, rejects or hires an application
export const statusEmailTemplate = (
  { name, status, jobTitle, zoneName, statusToken, hadAccount = true }: StatusEmail,
  email: string,
) => {
  const job = escapeHtml(jobTitle)
  const zone = escapeHtml(zoneName)
  const bodies: Record<ReviewStatus, string> = {
    SHORTLISTED: `<p>Good news: your application for <strong>${job}</strong> is shortlisted.
    We'll email you again once a decision is made.</p>`,
    REJECTED: `<p>Thank you for applying for <strong>${job}</strong>. We've decided not to go
    ahead with your application this time.</p>`,
    HIRED: hiredBody(job, zone, hadAccount, email),
  }

  return layout(SUBJECTS[status], `<p>Hi ${escapeHtml(name)},</p>${bodies[status]}`, statusToken)
}
