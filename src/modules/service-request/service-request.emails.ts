import { env } from "../../config/env.js"
import type { ServiceRequestType } from "../../generated/prisma/enums.js"
import { escapeHtml } from "../../utils/escape-html.js"
import { formatBdt } from "../payment/payment.invoice.js"

export const TYPE_LABELS: Record<ServiceRequestType, string> = {
  CONNECTION: "New connection",
  MOVE: "Move",
  METER_CHANGE: "Meter change",
  DISCONNECTION: "Disconnection",
}

export type ServiceRequestEmail =
  | { kind: "APPROVED"; fee: number }
  | { kind: "REJECTED"; reason: string }
  | { kind: "COMPLETED" }

const SUBJECTS: Record<ServiceRequestEmail["kind"], string> = {
  APPROVED: "Approved",
  REJECTED: "Not approved",
  COMPLETED: "Done",
}

const body = (label: string, email: ServiceRequestEmail) => {
  if (email.kind === "APPROVED") {
    return `<p>Your <strong>${label}</strong> request is approved. Pay the fee of
    ${formatBdt(email.fee)} from your connection page to go ahead.</p>`
  }

  if (email.kind === "REJECTED") {
    return `<p>Your <strong>${label}</strong> request wasn't approved: ${escapeHtml(email.reason)}</p>`
  }

  return `<p>Your <strong>${label}</strong> request is done.</p>`
}

export const serviceRequestEmailSubject = (type: ServiceRequestType, email: ServiceRequestEmail) =>
  `${TYPE_LABELS[type]} request: ${SUBJECTS[email.kind]}`

// Sent after a Zone Manager approves or rejects a request, and once it's applied
export const serviceRequestEmailTemplate = (
  name: string,
  type: ServiceRequestType,
  email: ServiceRequestEmail,
) => `
<div style="font-family: Arial, sans-serif; max-width: 480px; margin: auto; color: #1f2937">
  <h2 style="margin-bottom: 4px">${serviceRequestEmailSubject(type, email)}</h2>
  <p>Hi ${escapeHtml(name)},</p>
  ${body(TYPE_LABELS[type], email)}
  <p><a href="${env.CLIENT_URL}/dashboard/connection">Open your connection</a></p>
</div>
`
