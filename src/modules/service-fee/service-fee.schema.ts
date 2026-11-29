import z from "zod"

import { ServiceRequestType } from "../../generated/prisma/enums.js"

// The request types that cost something; a disconnection is free
const FEE_TYPES = [
  ServiceRequestType.CONNECTION,
  ServiceRequestType.MOVE,
  ServiceRequestType.METER_CHANGE,
] as const

export const feeTypeParamsSchema = z.strictObject({
  type: z.enum(FEE_TYPES, { error: "Use CONNECTION, MOVE or METER_CHANGE" }),
})

export type FeeTypeParams = z.output<typeof feeTypeParamsSchema>

// Whole taka; 100 keeps it above Stripe's smallest charge
export const updateServiceFeeSchema = z.strictObject({
  amount: z.int().min(100).max(10_000),
})

export type UpdateServiceFeePayload = z.output<typeof updateServiceFeeSchema>
