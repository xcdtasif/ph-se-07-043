import z from "zod"

import { ServiceRequestStatus, ServiceRequestType } from "../../generated/prisma/enums.js"
import { pagingShape } from "../../utils/paging-schema.js"
import { phoneSchema } from "../../utils/phone-schema.js"

// A meter's hardware serial
const meterNumberSchema = z
  .string()
  .trim()
  .regex(/^\d{12}$/, { error: "Meter number must be 12 digits" })

// House, road and anything else a technician needs to find the meter
export const addressSchema = z.string().trim().min(5).max(200)

const reasonSchema = z.string().trim().min(3).max(500)

/*
What each type needs. A connection asks for a phone only when the account has none; one sent
replaces the account's. Meter change and disconnection use the customer's own area
*/
export const createServiceRequestSchema = z.discriminatedUnion(
  "type",
  [
    z.strictObject({
      type: z.literal(ServiceRequestType.CONNECTION),
      areaId: z.uuid({ error: "Choose an area" }),
      address: addressSchema,
      phone: phoneSchema.optional(),
    }),
    z.strictObject({
      type: z.literal(ServiceRequestType.MOVE),
      areaId: z.uuid({ error: "Choose an area" }),
      address: addressSchema,
    }),
    z.strictObject({
      type: z.literal(ServiceRequestType.METER_CHANGE),
      reason: reasonSchema,
    }),
    z.strictObject({
      type: z.literal(ServiceRequestType.DISCONNECTION),
      reason: reasonSchema,
    }),
  ],
  { error: "Use CONNECTION, MOVE, METER_CHANGE or DISCONNECTION" },
)

export type CreateServiceRequestPayload = z.output<typeof createServiceRequestSchema>

const listFields = {
  ...pagingShape(),
  type: z.enum(ServiceRequestType).optional(),
  status: z.enum(ServiceRequestStatus).optional(),
}

export const myServiceRequestsQuerySchema = z.strictObject(listFields)

export type MyServiceRequestsQuery = z.output<typeof myServiceRequestsQuerySchema>

// A Zone Manager always gets their own zone; zoneId narrows an admin's list
export const zoneServiceRequestsQuerySchema = z.strictObject({
  ...listFields,
  zoneId: z.uuid().optional(),
  areaId: z.uuid().optional(),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
})

export type ZoneServiceRequestsQuery = z.output<typeof zoneServiceRequestsQuerySchema>

// A disconnection takes no meter; the other types need the one being installed
export const approveServiceRequestSchema = z.strictObject({
  meterNumber: meterNumberSchema.optional(),
})

export type ApproveServiceRequestPayload = z.output<typeof approveServiceRequestSchema>

export const rejectServiceRequestSchema = z.strictObject({
  reason: reasonSchema,
})

export type RejectServiceRequestPayload = z.output<typeof rejectServiceRequestSchema>
