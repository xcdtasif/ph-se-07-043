import z from "zod"

import { phoneSchema } from "../../utils/phone-schema.js"

export const nameSchema = z.string().trim().min(2).max(100)

// Either or both; a phone can be changed but not removed
export const updateMeSchema = z
  .strictObject({
    name: nameSchema.optional(),
    phone: phoneSchema.optional(),
  })
  .refine((payload) => Object.keys(payload).length > 0, {
    error: "Send at least one field to change",
  })

export type UpdateMePayload = z.output<typeof updateMeSchema>
