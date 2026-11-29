import type { Prisma } from "../generated/prisma/client.js"

// Each step that audits a new action adds it here; GET /admin/audit-logs filters by these
export const AUDIT_ACTIONS = [
  "USER_BANNED",
  "USER_UNBANNED",
  "ZONE_DELETED",
  "FEEDER_DELETED",
  "AREA_DELETED",
  "SLOT_CANCELLED",
  "SCHEDULE_DAY_CONFIRMED",
  "OUTAGE_CONFIRMED",
  "OUTAGE_ASSIGNED",
  "OUTAGE_STATUS_CHANGED",
  "EMPLOYMENT_ENDED",
  "PAYMENT_COMPLETED",
  "APPLICATION_STATUS_CHANGED",
  "EMPLOYEE_HIRED",
  "SERVICE_REQUEST_APPROVED",
  "SERVICE_REQUEST_REJECTED",
  "SERVICE_REQUEST_COMPLETED",
  "CUSTOMER_DISCONNECTED",
  "CUSTOMER_ADDRESS_CORRECTED",
  "SERVICE_FEE_CHANGED",
  "ZONE_CREATED",
  "ZONE_UPDATED",
  "FEEDER_CREATED",
  "FEEDER_UPDATED",
  "AREA_CREATED",
  "AREA_UPDATED",
  "JOB_POSTING_CREATED",
  "JOB_POSTING_UPDATED",
  "JOB_POSTING_DELETED",
  "OUTAGE_REPORT_DISMISSED",
] as const
export const AUDIT_ENTITY_TYPES = [
  "USER",
  "ZONE",
  "FEEDER",
  "AREA",
  "SLOT",
  "OUTAGE",
  "EMPLOYEE",
  "PAYMENT",
  "APPLICATION",
  "CUSTOMER",
  "SERVICE_REQUEST",
  "SERVICE_FEE",
  "JOB_POSTING",
  "OUTAGE_REPORT",
] as const

type AuditEntry = {
  // null when the system acted, e.g. a payment webhook
  actorId: string | null
  action: (typeof AUDIT_ACTIONS)[number]
  entityType: (typeof AUDIT_ENTITY_TYPES)[number]
  entityId: string
  before?: Prisma.InputJsonValue
  after?: Prisma.InputJsonValue
}

/*
Takes the transaction client, not prisma, so the log is written in the same transaction as the
change it records: both are saved or neither is
*/
export const writeAuditLog = (tx: Prisma.TransactionClient, entry: AuditEntry) =>
  tx.auditLog.create({ data: entry })

type JsonFields = Record<string, Prisma.InputJsonValue | null | undefined>

/*
An edit's before and after, holding only the fields it changes; a field left undefined wasn't
sent. null when nothing changes, so saving the same values isn't logged
*/
export const auditChanges = (current: JsonFields, next: JsonFields) => {
  const changed = Object.keys(next).filter(
    (key) => next[key] !== undefined && next[key] !== current[key],
  )

  if (changed.length === 0) {
    return null
  }

  return {
    before: Object.fromEntries(changed.map((key) => [key, current[key] ?? null])),
    after: Object.fromEntries(changed.map((key) => [key, next[key] ?? null])),
  }
}
