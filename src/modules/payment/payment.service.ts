import httpStatus from "http-status"
import type Stripe from "stripe"

import { env } from "../../config/env.js"
import type { Prisma } from "../../generated/prisma/client.js"
import { writeAuditLog } from "../../lib/audit.js"
import { sendMail } from "../../lib/mailer.js"
import { prisma } from "../../lib/prisma.js"
import { stripe } from "../../lib/stripe.js"
import { AppError } from "../../utils/app-error.js"
import { dhakaDaysFilter } from "../../utils/dhaka-time.js"
import { lockLiveRow } from "../../utils/lock-live-row.js"
import type { AuthUser } from "../auth/auth.user.js"
import { isOpenPosting } from "../job-posting/job-posting.service.js"
import {
  applyPaidRequest,
  sendServiceRequestEmail,
} from "../service-request/service-request.apply.js"
import { TYPE_LABELS } from "../service-request/service-request.emails.js"
import { invoiceEmailTemplate } from "./payment.emails.js"
import {
  buildInvoicePdf,
  type InvoiceData,
  invoiceFilename,
  ROLE_LABELS,
  toInvoiceNumber,
} from "./payment.invoice.js"
import type { AdminPaymentsQuery, MyPaymentsQuery } from "./payment.schema.js"

const CURRENCY = "bdt"

// Stripe needs a Checkout session to live at least 30 minutes
const CHECKOUT_EXPIRES_IN_SECONDS = 35 * 60

/*
A PENDING payment younger than a session's lifetime has a checkout that may still be paid. Going by
its age, not its status alone, keeps a missed "expired" webhook from blocking payment for good
*/
type CheckoutTarget = { applicationId: string } | { serviceRequestId: string }

const activeCheckoutWhere = (target: CheckoutTarget): Prisma.PaymentWhereInput => ({
  ...target,
  status: "PENDING",
  createdAt: { gt: new Date(Date.now() - CHECKOUT_EXPIRES_IN_SECONDS * 1000) },
})

// The session and intent ids stay on the server; the success page finds a payment by session_id
const paymentSelect = {
  id: true,
  amount: true,
  currency: true,
  status: true,
  paidAt: true,
  invoiceNumber: true,
  createdAt: true,
  updatedAt: true,
  // One of the two is set
  application: {
    select: {
      id: true,
      status: true,
      jobPosting: {
        select: {
          id: true,
          title: true,
          role: true,
          zone: { select: { id: true, name: true, code: true } },
        },
      },
    },
  },
  serviceRequest: {
    select: { id: true, type: true, status: true, area: { select: { id: true, name: true } } },
  },
} as const

// An admin also sees who paid: an applicant by name and email, a requester's account
const adminPaymentSelect = {
  ...paymentSelect,
  application: {
    select: { ...paymentSelect.application.select, name: true, email: true },
  },
  serviceRequest: {
    select: {
      ...paymentSelect.serviceRequest.select,
      user: { select: { id: true, name: true, email: true } },
    },
  },
} as const

type Checkout = {
  target: CheckoutTarget
  amount: number
  description: string
  email: string
  // Where Stripe sends the payer back; the payment pages unless given
  successUrl?: string
  cancelUrl?: string
}

/*
Inside the caller's transaction, which holds the target's row lock: hands back the open session
if there is one, else opens a new one and records its PENDING payment. Sessions it creates are
pushed to createdSessionIds, so the caller can expire them if the transaction fails
*/
const openCheckout = async (
  tx: Prisma.TransactionClient,
  { target, amount, description, email, successUrl, cancelUrl }: Checkout,
  createdSessionIds: string[],
) => {
  const active = await tx.payment.findFirst({
    where: activeCheckoutWhere(target),
    select: { ...paymentSelect, stripeSessionId: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  })

  if (active) {
    const { stripeSessionId, ...payment } = active
    const session = await stripe.checkout.sessions.retrieve(stripeSessionId)

    if (session.status === "open" && session.url) {
      return { ...payment, checkoutUrl: session.url }
    }

    // Paid, and the webhook hasn't processed it yet; a new session would be payable too
    if (session.status === "complete") {
      throw new AppError(httpStatus.CONFLICT, "Your payment is being processed")
    }
  }

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: CURRENCY,
          // In poisha
          unit_amount: amount * 100,
          product: env.STRIPE_PRODUCT_ID,
        },
      },
    ],
    customer_email: email,
    custom_text: { submit: { message: description } },
    payment_intent_data: { description },
    client_reference_id: "applicationId" in target ? target.applicationId : target.serviceRequestId,
    metadata: target,
    expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_EXPIRES_IN_SECONDS,
    success_url:
      successUrl ?? `${env.CLIENT_URL}/payments/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: cancelUrl ?? `${env.CLIENT_URL}/payments/cancel`,
  })

  createdSessionIds.push(session.id)

  if (!session.url) {
    throw new AppError(httpStatus.BAD_GATEWAY, "Couldn't create a checkout session")
  }

  const payment = await tx.payment.create({
    data: { ...target, amount, currency: CURRENCY, stripeSessionId: session.id },
    select: paymentSelect,
  })

  return { ...payment, checkoutUrl: session.url }
}

/*
Runs work in a transaction that may open a Checkout session; if it fails, the sessions it opened
are expired, so nobody can pay a session with no payment behind it
*/
const withCheckout = async <T>(
  work: (tx: Prisma.TransactionClient, createdSessionIds: string[]) => Promise<T>,
) => {
  const createdSessionIds: string[] = []

  try {
    // The timeout covers the Stripe calls made while the target's row is locked
    return await prisma.$transaction((tx) => work(tx, createdSessionIds), { timeout: 30_000 })
  } catch (err) {
    await Promise.all(
      createdSessionIds.map((id) => stripe.checkout.sessions.expire(id).catch(() => undefined)),
    )

    throw err
  }
}

/*
Opens a Checkout session for the application's fee, or hands back the one still open, so an
applicant who closed the tab has one payable session. Whoever holds the status link can pay; Stripe
brings them back to it. The application row is locked meanwhile, so a double click waits and then
reuses the session too
*/
const createCheckout = async (statusToken: string) => {
  const application = await prisma.application.findUnique({
    where: { statusToken },
    select: {
      id: true,
      email: true,
      jobPostingId: true,
      jobPosting: { select: { title: true, applicationFee: true } },
    },
  })

  if (!application) {
    throw new AppError(httpStatus.NOT_FOUND, "Application not found")
  }

  const applicationId = application.id
  const { title, applicationFee } = application.jobPosting
  const statusPage = `${env.CLIENT_URL}/applications/status/${statusToken}`

  return withCheckout(async (tx, createdSessionIds) => {
    // Locks the row until commit; nothing changes if it isn't waiting for payment
    const { count } = await tx.application.updateMany({
      where: { id: applicationId, status: "PAYMENT_PENDING" },
      data: { status: "PAYMENT_PENDING" },
    })

    if (count === 0) {
      throw new AppError(httpStatus.CONFLICT, "This application's fee is already paid")
    }

    // Closing the posting waits for this; paying after it closed would be a late application
    if (!(await lockLiveRow(tx, "job_postings", application.jobPostingId, "SHARE"))) {
      throw new AppError(httpStatus.CONFLICT, "This job posting is closed")
    }

    const posting = await tx.jobPosting.findUniqueOrThrow({
      where: { id: application.jobPostingId },
      select: { status: true, deadline: true },
    })

    if (!isOpenPosting(posting)) {
      throw new AppError(httpStatus.CONFLICT, "This job posting is closed")
    }

    return openCheckout(
      tx,
      {
        target: { applicationId },
        amount: applicationFee,
        description: `Application fee: ${title}`,
        email: application.email,
        successUrl: `${statusPage}?paid=1`,
        cancelUrl: statusPage,
      },
      createdSessionIds,
    )
  })
}

/*
Opens a Checkout session for an approved request's fee, or hands back the one still open. The
request row is locked meanwhile, so a double click reuses the session and a cancel waits
*/
const createServiceRequestCheckout = async (user: AuthUser, serviceRequestId: string) => {
  const request = await prisma.serviceRequest.findUnique({
    where: { id: serviceRequestId },
    select: { userId: true, type: true },
  })

  if (!request) {
    throw new AppError(httpStatus.NOT_FOUND, "Service request not found")
  }

  if (request.userId !== user.id) {
    throw new AppError(httpStatus.FORBIDDEN, "This request isn't yours")
  }

  return withCheckout(async (tx, createdSessionIds) => {
    const { count } = await tx.serviceRequest.updateMany({
      where: { id: serviceRequestId, status: "APPROVED", fee: { not: null } },
      data: { status: "APPROVED" },
    })

    if (count === 0) {
      throw new AppError(httpStatus.CONFLICT, "Only an approved request's fee can be paid")
    }

    const { fee } = await tx.serviceRequest.findUniqueOrThrow({
      where: { id: serviceRequestId },
      select: { fee: true },
    })

    return openCheckout(
      tx,
      {
        target: { serviceRequestId },
        amount: fee ?? 0,
        description: `${TYPE_LABELS[request.type]} fee`,
        email: user.email,
      },
      createdSessionIds,
    )
  })
}

/*
Expires the request's checkouts that may still be paid, once it's cancelled. Best effort: Stripe's
"expired" webhook then marks them FAILED, and one paid meanwhile applies nothing
*/
export const expireOpenCheckouts = async (serviceRequestId: string) => {
  const payments = await prisma.payment.findMany({
    where: activeCheckoutWhere({ serviceRequestId }),
    select: { stripeSessionId: true },
  })

  await Promise.all(
    payments.map(({ stripeSessionId }) =>
      stripe.checkout.sessions.expire(stripeSessionId).catch(() => undefined),
    ),
  )
}

/*
Marks the payment COMPLETED with its invoice number and submits the application or applies the
service request, in one transaction with the audit logs. Stripe retries webhooks, so a payment
that's no longer PENDING is skipped. Returns the payment only when this call completed it, so a
replay sends no second invoice
*/
const completePayment = async (session: Stripe.Checkout.Session) =>
  prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: { stripeSessionId: session.id },
      select: { id: true, applicationId: true, serviceRequestId: true },
    })

    if (!payment) {
      return null
    }

    const paymentIntentId =
      typeof session.payment_intent === "string"
        ? session.payment_intent
        : (session.payment_intent?.id ?? null)
    const paidAt = new Date()
    const invoiceNumber = toInvoiceNumber(payment.id, paidAt)

    const { count } = await tx.payment.updateMany({
      where: { id: payment.id, status: "PENDING" },
      data: { status: "COMPLETED", paymentIntentId, paidAt, invoiceNumber },
    })

    if (count === 0) {
      return null
    }

    await writeAuditLog(tx, {
      actorId: null,
      action: "PAYMENT_COMPLETED",
      entityType: "PAYMENT",
      entityId: payment.id,
      before: { status: "PENDING" },
      after: { status: "COMPLETED", paidAt: paidAt.toISOString(), invoiceNumber },
    })

    if (payment.serviceRequestId) {
      const applied = await applyPaidRequest(tx, payment.serviceRequestId)

      return { id: payment.id, appliedRequestId: applied ? payment.serviceRequestId : null }
    }

    // The check constraint sets exactly one of the two ids
    if (!payment.applicationId) {
      return { id: payment.id, appliedRequestId: null }
    }

    const { count: submitted } = await tx.application.updateMany({
      where: { id: payment.applicationId, status: "PAYMENT_PENDING" },
      data: { status: "SUBMITTED" },
    })

    // Two sessions both paid; the second needs a refund, which isn't built yet (plan step 27)
    if (submitted === 0) {
      console.error(
        `Payment ${payment.id} was paid but application ${payment.applicationId} was already paid`,
      )
    }

    return { id: payment.id, appliedRequestId: null }
  })

// What the invoice shows, for a COMPLETED payment
const invoiceSelect = {
  id: true,
  status: true,
  amount: true,
  paidAt: true,
  invoiceNumber: true,
  paymentIntentId: true,
  application: {
    select: {
      name: true,
      email: true,
      phone: true,
      jobPosting: { select: { title: true, role: true, zone: { select: { name: true } } } },
    },
  },
  serviceRequest: {
    select: {
      userId: true,
      type: true,
      address: true,
      meterNumber: true,
      user: { select: { name: true, email: true, phone: true } },
      area: { select: { name: true } },
    },
  },
} as const

type InvoicePayment = Prisma.PaymentGetPayload<{ select: typeof invoiceSelect }>

// Whether this user paid it: an application by its email, a service request by its requester
const isPayer = (user: AuthUser, { application, serviceRequest }: InvoicePayment) =>
  application ? application.email === user.email : serviceRequest?.userId === user.id

// The invoice's fields, which a COMPLETED payment always has
const toInvoice = (payment: InvoicePayment): InvoiceData | null => {
  const { invoiceNumber, paidAt, application, serviceRequest } = payment

  if (payment.status !== "COMPLETED" || !invoiceNumber || !paidAt) {
    return null
  }

  const base = {
    id: payment.id,
    invoiceNumber,
    amount: payment.amount,
    paidAt,
    paymentIntentId: payment.paymentIntentId,
  }

  if (application) {
    const { jobPosting } = application

    return {
      ...base,
      billedTo: { name: application.name, email: application.email, phone: application.phone },
      item: {
        title: `Application fee: ${jobPosting.title}`,
        detail: `${ROLE_LABELS[jobPosting.role]}, ${jobPosting.zone.name}`,
      },
    }
  }

  if (serviceRequest) {
    const { type, address, meterNumber, area } = serviceRequest

    return {
      ...base,
      billedTo: serviceRequest.user,
      item: {
        title: `${TYPE_LABELS[type]} fee`,
        detail: [address, area.name, meterNumber && `Meter ${meterNumber}`]
          .filter(Boolean)
          .join(", "),
      },
    }
  }

  return null
}

/*
Emails the payer their invoice once the payment is committed. A notification: a failure is logged,
and the invoice stays downloadable from GET /payments/:id/invoice
*/
const sendInvoiceEmail = async (paymentId: string) => {
  try {
    const invoice = toInvoice(
      await prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, select: invoiceSelect }),
    )

    if (!invoice) {
      return
    }

    const pdf = await buildInvoicePdf(invoice)

    await sendMail({
      to: invoice.billedTo.email,
      subject: `Your GridLine invoice ${invoice.invoiceNumber}`,
      html: invoiceEmailTemplate({
        name: invoice.billedTo.name,
        itemTitle: invoice.item.title,
        amount: invoice.amount,
        paidAt: invoice.paidAt,
        invoiceNumber: invoice.invoiceNumber,
      }),
      attachments: [
        {
          filename: invoiceFilename(invoice.invoiceNumber),
          content: pdf,
          contentType: "application/pdf",
        },
      ],
    })
  } catch (err) {
    console.error(`Invoice email for payment ${paymentId} failed`, err)
  }
}

// An expired session leaves the application or request waiting for payment, so the user can pay again
const failPayment = async (session: Stripe.Checkout.Session) => {
  await prisma.payment.updateMany({
    where: { stripeSessionId: session.id, status: "PENDING" },
    data: { status: "FAILED" },
  })
}

const handleWebhook = async (rawBody: Buffer, signature: string) => {
  // Throws a signature error, which the error handler turns into a 400
  const event = stripe.webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET)

  if (event.type === "checkout.session.completed") {
    if (event.data.object.payment_status === "paid") {
      const completed = await completePayment(event.data.object)

      // Awaited, since a serverless function may be frozen once the webhook is answered
      if (completed) {
        await sendInvoiceEmail(completed.id)

        if (completed.appliedRequestId) {
          await sendServiceRequestEmail(completed.appliedRequestId, { kind: "COMPLETED" })
        }
      }
    }
  } else if (event.type === "checkout.session.expired") {
    await failPayment(event.data.object)
  }
}

const getMyPayments = async (user: AuthUser, query: MyPaymentsQuery) => {
  const { page, limit, status, sessionId } = query

  const where: Prisma.PaymentWhereInput = {
    OR: [{ application: { email: user.email } }, { serviceRequest: { userId: user.id } }],
    ...(status && { status }),
    ...(sessionId && { stripeSessionId: sessionId }),
  }

  const [payments, total] = await Promise.all([
    prisma.payment.findMany({
      where,
      select: paymentSelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.payment.count({ where }),
  ])

  return { payments, meta: { page, limit, total } }
}

// Every payment, newest first, filtered by status, payer or invoice number, and the day it opened
const getAllPayments = async (query: AdminPaymentsQuery) => {
  const { page, limit, status, search, from, to } = query

  const where: Prisma.PaymentWhereInput = {
    ...(status && { status }),
    ...((from || to) && { createdAt: dhakaDaysFilter(from, to) }),
    ...(search && {
      OR: [
        { invoiceNumber: { contains: search, mode: "insensitive" } },
        { application: { name: { contains: search, mode: "insensitive" } } },
        { application: { email: { contains: search, mode: "insensitive" } } },
        { serviceRequest: { user: { name: { contains: search, mode: "insensitive" } } } },
        { serviceRequest: { user: { email: { contains: search, mode: "insensitive" } } } },
      ],
    }),
  }

  const [payments, total] = await Promise.all([
    prisma.payment.findMany({
      where,
      select: adminPaymentSelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.payment.count({ where }),
  ])

  return { payments, meta: { page, limit, total } }
}

// The payer's invoice as a PDF; an admin can download anyone's
const getInvoice = async (user: AuthUser, paymentId: string) => {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    select: invoiceSelect,
  })

  if (!payment) {
    throw new AppError(httpStatus.NOT_FOUND, "Payment not found")
  }

  if (!isPayer(user, payment) && user.employee?.role !== "ADMIN") {
    throw new AppError(httpStatus.FORBIDDEN, "This payment isn't yours")
  }

  const invoice = toInvoice(payment)

  if (!invoice) {
    throw new AppError(httpStatus.CONFLICT, "Only a completed payment has an invoice")
  }

  return { filename: invoiceFilename(invoice.invoiceNumber), pdf: await buildInvoicePdf(invoice) }
}

export const paymentService = {
  createCheckout,
  createServiceRequestCheckout,
  handleWebhook,
  getMyPayments,
  getAllPayments,
  getInvoice,
}
