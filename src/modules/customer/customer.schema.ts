import z from "zod"

import { pagingShape } from "../../utils/paging-schema.js"
import { addressSchema } from "../service-request/service-request.schema.js"

// A Zone Manager always gets their own zone; zoneId narrows an admin's list
export const customerListQuerySchema = z.strictObject({
  ...pagingShape(),
  // The customer's name, email, phone or meter number
  search: z.string().trim().min(1).max(100).optional(),
  zoneId: z.uuid().optional(),
  areaId: z.uuid().optional(),
})

export type CustomerListQuery = z.output<typeof customerListQuerySchema>

// Fixing a typo; a new address in another place is a move request
export const correctAddressSchema = z.strictObject({
  address: addressSchema,
})

export type CorrectAddressPayload = z.output<typeof correctAddressSchema>

export const disconnectCustomerSchema = z.strictObject({
  reason: z.string().trim().min(3).max(500),
})

export type DisconnectCustomerPayload = z.output<typeof disconnectCustomerSchema>
