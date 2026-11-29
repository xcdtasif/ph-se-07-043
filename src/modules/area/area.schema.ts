import z from "zod"

import { pagingShape } from "../../utils/paging-schema.js"
import { gridNameSchema } from "../zone/zone.schema.js"

export const areaListQuerySchema = z.strictObject({
  ...pagingShape({ fallback: 20, max: 100 }),
  search: z.string().trim().min(1).max(100).optional(),
  zoneId: z.uuid().optional(),
  feederId: z.uuid().optional(),
})

export type AreaListQuery = z.output<typeof areaListQuerySchema>

export const createAreaSchema = z.strictObject({
  feederId: z.uuid(),
  name: gridNameSchema,
})

export type CreateAreaPayload = z.output<typeof createAreaSchema>

// An area stays on its feeder: moving it would change its customers' schedules and outages
export const updateAreaSchema = z.strictObject({
  name: gridNameSchema,
})

export type UpdateAreaPayload = z.output<typeof updateAreaSchema>
