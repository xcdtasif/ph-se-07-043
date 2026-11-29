import { randomUUID } from "node:crypto"

import type { ServiceRequestStatus, ServiceRequestType } from "../../generated/prisma/enums.js"
import { prisma } from "../../lib/prisma.js"
import { toInvoiceNumber } from "../../modules/payment/payment.invoice.js"
import { logCount } from "../utils/log-count.js"

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
const MINUTE_MS = 60 * 1000

// The Zone Manager reviews a request this long after it's sent; the audit log seeder reads it too
export const REVIEW_AFTER_HOURS = 4

// An approved request is paid this long after the review, which completes it
const PAID_AFTER_HOURS = 20

type SeedRequest = {
  email: string
  type: ServiceRequestType
  status: ServiceRequestStatus
  daysAgo: number
  // CONNECTION and MOVE: where the meter goes; the others use the customer's area
  areaName?: string
  address?: string
  // METER_CHANGE and DISCONNECTION
  reason?: string
  // The meter installed, once approved
  meterNumber?: string
  rejectReason?: string
}

/*
Every type and status. Each connected customer in a zone with a Zone Manager got their connection
through a completed request, matching their current address and meter unless a later move or meter
change replaced them. Zone Manager 01 has a pending request of each type to approve or reject;
Customer 01 has an approved meter change to pay (or cancel), and a rejected and a cancelled one;
Customer 08's connection was rejected, so they can try again. Uttara has no Zone Manager, so
Customer 06 has none
*/
const REQUESTS: SeedRequest[] = [
  {
    email: "customer01@example.com",
    type: "CONNECTION",
    status: "COMPLETED",
    daysAgo: 120,
    areaName: "Mirpur 10, Block C",
    address: "House 12, Road 4",
    meterNumber: "100000000001",
  },
  {
    email: "customer01@example.com",
    type: "MOVE",
    status: "CANCELLED",
    daysAgo: 40,
    areaName: "Mirpur 11, Block B",
    address: "House 40, Road 9",
  },
  {
    email: "customer01@example.com",
    type: "METER_CHANGE",
    status: "REJECTED",
    daysAgo: 25,
    reason: "The meter's display flickers at night",
    rejectReason: "A technician checked it: the meter reads correctly, only the backlight flickers",
  },
  {
    email: "customer01@example.com",
    type: "METER_CHANGE",
    status: "APPROVED",
    daysAgo: 2,
    reason: "The keypad no longer takes recharge codes",
    meterNumber: "100000000101",
  },
  {
    email: "customer02@example.com",
    type: "CONNECTION",
    status: "COMPLETED",
    daysAgo: 110,
    areaName: "Mirpur 10, Block C",
    address: "House 7, Road 2",
    meterNumber: "100000000002",
  },
  {
    email: "customer02@example.com",
    type: "MOVE",
    status: "PENDING",
    daysAgo: 1,
    areaName: "Pallabi, Section 7",
    address: "House 2, Road 5",
  },
  {
    email: "customer03@example.com",
    type: "CONNECTION",
    status: "COMPLETED",
    daysAgo: 100,
    areaName: "Pallabi, Section 6",
    address: "House 21, Lane 3",
    meterNumber: "100000000003",
  },
  {
    email: "customer03@example.com",
    type: "METER_CHANGE",
    status: "PENDING",
    daysAgo: 0.5,
    reason: "The meter shows far more units than we use",
  },
  {
    email: "customer04@example.com",
    type: "CONNECTION",
    status: "COMPLETED",
    daysAgo: 150,
    areaName: "Dhanmondi Road 32",
    address: "House 18, Road 32",
    meterNumber: "100000000014",
  },
  {
    email: "customer04@example.com",
    type: "MOVE",
    status: "COMPLETED",
    daysAgo: 60,
    areaName: "Dhanmondi Road 27",
    address: "House 5, Road 27",
    meterNumber: "100000000004",
  },
  {
    email: "customer05@example.com",
    type: "CONNECTION",
    status: "COMPLETED",
    daysAgo: 130,
    areaName: "Jigatola",
    address: "House 9, Jigatola Lane",
    meterNumber: "100000000005",
  },
  {
    email: "customer07@example.com",
    type: "CONNECTION",
    status: "COMPLETED",
    daysAgo: 90,
    areaName: "Mirpur 10, Block A",
    address: "House 3, Road 1",
    meterNumber: "100000000017",
  },
  {
    email: "customer07@example.com",
    type: "METER_CHANGE",
    status: "COMPLETED",
    daysAgo: 45,
    reason: "The meter burned out in a storm",
    meterNumber: "100000000007",
  },
  {
    email: "customer07@example.com",
    type: "DISCONNECTION",
    status: "PENDING",
    daysAgo: 1,
    reason: "Moving abroad, please end the connection",
  },
  {
    email: "customer08@example.com",
    type: "CONNECTION",
    status: "REJECTED",
    daysAgo: 10,
    areaName: "Mirpur 11, Block B",
    address: "Flat 3B, Mirpur 11",
    rejectReason: "We couldn't find this address; add the house and road number",
  },
  {
    email: "customer09@example.com",
    type: "CONNECTION",
    status: "PENDING",
    daysAgo: 0.25,
    areaName: "Mirpur 12, Block D",
    address: "House 6, Road 3",
  },
  {
    email: "technician01@example.com",
    type: "CONNECTION",
    status: "COMPLETED",
    daysAgo: 80,
    areaName: "Hazaribagh",
    address: "House 30, Hazaribagh Road",
    meterNumber: "100000000021",
  },
  {
    email: "zonemanager01@example.com",
    type: "CONNECTION",
    status: "COMPLETED",
    daysAgo: 70,
    areaName: "Jigatola",
    address: "House 2, Jigatola Lane",
    meterNumber: "100000000022",
  },
]

const hoursAfter = (date: Date, hours: number) => new Date(date.getTime() + hours * HOUR_MS)

// Safe to run again: a user who already has a request keeps theirs
export const seedServiceRequests = async () => {
  const emails = [...new Set(REQUESTS.map((seed) => seed.email))]
  const [users, areas, managers, fees] = await Promise.all([
    prisma.user.findMany({
      where: { email: { in: emails }, serviceRequests: { none: {} } },
      select: {
        id: true,
        email: true,
        customers: {
          where: { endedAt: null },
          select: { id: true, areaId: true, address: true },
        },
      },
    }),
    prisma.area.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, feeder: { select: { zoneId: true } } },
    }),
    prisma.employee.findMany({
      where: { role: "ZONE_MANAGER", endedAt: null },
      select: { userId: true, zoneId: true },
    }),
    prisma.serviceFee.findMany({ select: { type: true, amount: true } }),
  ])
  const userByEmail = new Map(users.map((user) => [user.email, user]))
  const areaByName = new Map(areas.map((area) => [area.name, area]))
  const areaById = new Map(areas.map((area) => [area.id, area]))
  const managerOfZone = new Map(managers.map((manager) => [manager.zoneId, manager.userId]))
  const feeOf = new Map(fees.map((fee) => [fee.type, fee.amount]))
  let count = 0

  for (const seed of REQUESTS) {
    const user = userByEmail.get(seed.email)

    if (!user) continue

    const customer = user.customers[0]
    const area = seed.areaName
      ? areaByName.get(seed.areaName)
      : customer && areaById.get(customer.areaId)
    const reviewedById = area && managerOfZone.get(area.feeder.zoneId)

    // A request needs its area and a Zone Manager to review it; the others need a connection
    if (!area || !reviewedById || (seed.type !== "CONNECTION" && !customer)) continue

    const createdAt = new Date(Date.now() - seed.daysAgo * DAY_MS)
    const reviewedAt = hoursAfter(createdAt, REVIEW_AFTER_HOURS)
    const reviewed = seed.status !== "PENDING" && seed.status !== "CANCELLED"
    const fee = reviewed && seed.status !== "REJECTED" ? (feeOf.get(seed.type) ?? null) : null
    const paidAt =
      seed.status === "COMPLETED" && fee !== null ? hoursAfter(reviewedAt, PAID_AFTER_HOURS) : null
    const paymentId = randomUUID()
    const updatedAt =
      paidAt ??
      (reviewed ? reviewedAt : seed.status === "CANCELLED" ? hoursAfter(createdAt, 1) : createdAt)

    await prisma.$transaction(async (tx) => {
      await tx.serviceRequest.create({
        data: {
          userId: user.id,
          customerId: seed.type === "CONNECTION" ? null : customer!.id,
          type: seed.type,
          status: seed.status,
          areaId: area.id,
          address: seed.address ?? null,
          reason: seed.reason ?? null,
          meterNumber: seed.meterNumber ?? null,
          fee,
          rejectReason: seed.rejectReason ?? null,
          reviewedById: reviewed ? reviewedById : null,
          createdAt,
          updatedAt,
          // Fake session id: nothing asks Stripe about a payment that isn't PENDING
          ...(paidAt &&
            fee !== null && {
              payments: {
                create: {
                  id: paymentId,
                  amount: fee,
                  status: "COMPLETED",
                  stripeSessionId: `cs_seed_${paymentId}`,
                  paidAt,
                  invoiceNumber: toInvoiceNumber(paymentId, paidAt),
                  createdAt: new Date(paidAt.getTime() - 2 * MINUTE_MS),
                  updatedAt: paidAt,
                },
              },
            }),
        },
      })

      // The connection dates from the request that created it
      if (seed.type === "CONNECTION" && paidAt && customer) {
        await tx.customer.update({ where: { id: customer.id }, data: { createdAt: paidAt } })
      }
    })

    count++
  }

  logCount(count, "service request", "service requests", "seeded")
}
