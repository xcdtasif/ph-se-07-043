import z from "zod"

import { OutageReportStatus } from "../../generated/prisma/enums.js"
import { pagingShape } from "../../utils/paging-schema.js"

// The area comes from the customer's profile, so the body only describes what happened
export const createReportSchema = z.strictObject({
  description: z
    .string({ error: "Describe what happened" })
    .trim()
    .min(1, { error: "Describe what happened" })
    .max(500),
})

export type CreateReportPayload = z.output<typeof createReportSchema>

const pageSchema = {
  ...pagingShape(),
  status: z.enum(OutageReportStatus).optional(),
}

export const myReportsQuerySchema = z.strictObject(pageSchema)

export type MyReportsQuery = z.output<typeof myReportsQuerySchema>

export const zoneReportsQuerySchema = z.strictObject({
  ...pageSchema,
  areaId: z.uuid().optional(),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
})

export type ZoneReportsQuery = z.output<typeof zoneReportsQuerySchema>

export const dismissReportSchema = z.strictObject({
  reason: z.string().trim().min(3).max(500),
})

export type DismissReportPayload = z.output<typeof dismissReportSchema>
