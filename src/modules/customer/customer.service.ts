import httpStatus from "http-status"

import type { Prisma } from "../../generated/prisma/client.js"
import { writeAuditLog } from "../../lib/audit.js"
import { prisma } from "../../lib/prisma.js"
import { AppError } from "../../utils/app-error.js"
import { lockActiveCustomer } from "../../utils/lock-customer.js"
import { managedZoneId } from "../../utils/managed-zone.js"
import { zoneScope } from "../../utils/zone-scope.js"
import type { AuthUser } from "../auth/auth.user.js"
import { expireOpenCheckouts } from "../payment/payment.service.js"
import type {
  CorrectAddressPayload,
  CustomerListQuery,
  DisconnectCustomerPayload,
} from "./customer.schema.js"

const customerSelect = {
  id: true,
  address: true,
  meterNumber: true,
  createdAt: true,
  updatedAt: true,
  area: {
    select: {
      id: true,
      name: true,
      feeder: {
        select: { id: true, name: true, code: true, zone: { select: { id: true, name: true } } },
      },
    },
  },
  user: { select: { id: true, name: true, email: true, phone: true } },
} as const

// Active customers, by name
const getCustomers = async (user: AuthUser, query: CustomerListQuery) => {
  const { page, limit, search, areaId } = query
  const zoneId = zoneScope(user, query.zoneId)

  const where: Prisma.CustomerWhereInput = {
    endedAt: null,
    ...(zoneId && { area: { feeder: { zoneId } } }),
    ...(areaId && { areaId }),
    ...(search && {
      OR: [
        { meterNumber: { contains: search } },
        { user: { name: { contains: search, mode: "insensitive" } } },
        { user: { email: { contains: search, mode: "insensitive" } } },
        { user: { phone: { contains: search } } },
      ],
    }),
  }

  const [customers, total] = await Promise.all([
    prisma.customer.findMany({
      where,
      select: customerSelect,
      orderBy: [{ user: { name: "asc" } }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.customer.count({ where }),
  ])

  return { customers, meta: { page, limit, total } }
}

/*
Locks an active customer in the Zone Manager's zone FOR UPDATE and returns what changes need.
Approving a move or meter change takes the same lock, so neither runs halfway through these
*/
const lockManagedCustomer = async (tx: Prisma.TransactionClient, user: AuthUser, id: string) => {
  const customer = (await lockActiveCustomer(tx, id, "UPDATE"))
    ? await tx.customer.findUnique({
        where: { id },
        select: {
          userId: true,
          address: true,
          area: { select: { feeder: { select: { zoneId: true } } } },
        },
      })
    : null

  if (!customer) {
    throw new AppError(httpStatus.NOT_FOUND, "Customer not found, or already disconnected")
  }

  if (customer.area.feeder.zoneId !== managedZoneId(user)) {
    throw new AppError(httpStatus.FORBIDDEN, "This customer isn't in your zone")
  }

  return customer
}

// Fixes the address within the same area: no meter change, no fee
const correctAddress = async (user: AuthUser, id: string, { address }: CorrectAddressPayload) =>
  prisma.$transaction(async (tx) => {
    const customer = await lockManagedCustomer(tx, user, id)

    if (customer.address === address) {
      throw new AppError(httpStatus.BAD_REQUEST, "That's the address already on record", [
        { path: "address", message: "Enter the corrected address" },
      ])
    }

    const updated = await tx.customer.update({
      where: { id },
      data: { address },
      select: customerSelect,
    })

    await writeAuditLog(tx, {
      actorId: user.id,
      action: "CUSTOMER_ADDRESS_CORRECTED",
      entityType: "CUSTOMER",
      entityId: id,
      before: { address: customer.address },
      after: { address },
    })

    return updated
  })

/*
Ends a connection, frees its meter and cancels the customer's open request. A checkout still open
for that request is expired afterwards
*/
const disconnectCustomer = async (
  user: AuthUser,
  id: string,
  { reason }: DisconnectCustomerPayload,
) => {
  const { customer, cancelledIds } = await prisma.$transaction(async (tx) => {
    const { userId } = await lockManagedCustomer(tx, user, id)
    const endedAt = new Date()

    const open = await tx.serviceRequest.findMany({
      where: { userId, status: { in: ["PENDING", "APPROVED"] } },
      select: { id: true },
    })

    await tx.serviceRequest.updateMany({
      where: { id: { in: open.map((request) => request.id) } },
      data: { status: "CANCELLED" },
    })

    const ended = await tx.customer.update({
      where: { id },
      data: { endedAt, endReason: reason },
      select: { ...customerSelect, endedAt: true, endReason: true },
    })

    await writeAuditLog(tx, {
      actorId: user.id,
      action: "CUSTOMER_DISCONNECTED",
      entityType: "CUSTOMER",
      entityId: id,
      before: { endedAt: null },
      after: { endedAt: endedAt.toISOString(), endReason: reason },
    })

    return { customer: ended, cancelledIds: open.map((request) => request.id) }
  })

  await Promise.all(cancelledIds.map((requestId) => expireOpenCheckouts(requestId)))

  return customer
}

export const customerService = { getCustomers, correctAddress, disconnectCustomer }
