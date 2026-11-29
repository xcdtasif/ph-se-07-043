import z from "zod"

import { gridCodeSchema, gridNameSchema, updateZoneSchema } from "../zone/zone.schema.js"

export const feederListQuerySchema = z.strictObject({
  zoneId: z.uuid().optional(),
})

export type FeederListQuery = z.output<typeof feederListQuerySchema>

export const createFeederSchema = z.strictObject({
  zoneId: z.uuid(),
  name: gridNameSchema,
  code: gridCodeSchema,
})

export type CreateFeederPayload = z.output<typeof createFeederSchema>

// A feeder stays in its zone (moving it would move its areas and customers too), so like a zone
// it takes a new name, code or both
export const updateFeederSchema = updateZoneSchema

export type UpdateFeederPayload = z.output<typeof updateFeederSchema>
