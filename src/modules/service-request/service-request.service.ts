import httpStatus from "http-status"

import { Prisma } from "../../generated/prisma/client.js"
import { writeAuditLog } from "../../lib/audit.js"
import { prisma } from "../../lib/prisma.js"
import { AppError } from "../../utils/app-error.js"
import { lockActiveCustomer } from "../../utils/lock-customer.js"
import { lockLiveRow } from "../../utils/lock-live-row.js"
import { managedZoneId } from "../../utils/managed-zone.js"
import { zoneScope } from "../../utils/zone-scope.js"
import type { AuthUser } from "../auth/auth.user.js"
import { expireOpenCheckouts } from "../payment/payment.service.js"
import { sendServiceRequestEmail } from "./service-request.apply.js"
import type {
  ApproveServiceRequestPayload,
  CreateServiceRequestPayload,
  MyServiceRequestsQuery,
  RejectServiceRequestPayload,
  ZoneServiceRequestsQuery,
} from "./service-request.schema.js"
import { reviewServiceRequestSelect, serviceRequestSelect } from "./service-request.select.js"

const OPEN_STATUSES = ["PENDING", "APPROVED"] as const

const notFound = () => new AppError(httpStatus.NOT_FOUND, "Service request not found")

const noConnection = () => new AppError(httpStatus.FORBIDDEN, "Request a connection first")

const areaNotFound = () =>
  new AppError(httpStatus.NOT_FOUND, "Area not found", [
    { path: "areaId", message: "Area not found" },
  ])

const openRequestExists = () =>
  new AppError(
    httpStatus.CONFLICT,
    "You already have an open request; cancel it or wait for it to finish",
  )

const isUniqueViolation = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002"

/*
Opens a request. One open request per user: the partial unique index decides two sent at once.
The area is locked FOR SHARE, so it can't be deleted before the request is saved
*/
const createServiceRequest = async (user: AuthUser, payload: CreateServiceRequestPayload) => {
  const { customer } = user

  // An admin covers every zone, so never holds a connection that one zone's manager reviews
  if (user.employee?.role === "ADMIN") {
    throw new AppError(httpStatus.FORBIDDEN, "An admin can't hold a connection")
  }

  if (payload.type === "CONNECTION" && customer) {
    throw new AppError(httpStatus.CONFLICT, "You're already connected")
  }

  if (payload.type !== "CONNECTION" && !customer) {
    throw noConnection()
  }

  if (payload.type === "CONNECTION" && !payload.phone && !user.phone) {
    throw new AppError(httpStatus.BAD_REQUEST, "Add a phone number so we can reach you", [
      { path: "phone", message: "Required" },
    ])
  }

  if (
    payload.type === "MOVE" &&
    payload.areaId === customer?.areaId &&
    payload.address === customer.address
  ) {
    throw new AppError(httpStatus.BAD_REQUEST, "That's your current address", [
      { path: "address", message: "Enter the address you're moving to" },
    ])
  }

  const open = await prisma.serviceRequest.findFirst({
    where: { userId: user.id, status: { in: [...OPEN_STATUSES] } },
    select: { id: true },
  })

  if (open) {
    throw openRequestExists()
  }

  const areaId = "areaId" in payload ? payload.areaId : customer!.areaId

  try {
    return await prisma.$transaction(async (tx) => {
      if (!(await lockLiveRow(tx, "areas", areaId, "SHARE"))) {
        throw areaNotFound()
      }

      if (payload.type === "CONNECTION" && payload.phone) {
        await tx.user.update({ where: { id: user.id }, data: { phone: payload.phone } })
      }

      return tx.serviceRequest.create({
        data: {
          userId: user.id,
          customerId: payload.type === "CONNECTION" ? null : customer!.id,
          type: payload.type,
          areaId,
          address: "address" in payload ? payload.address : null,
          reason: "reason" in payload ? payload.reason : null,
        },
        select: serviceRequestSelect,
      })
    })
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw openRequestExists()
    }

    throw err
  }
}

// The user's own requests, newest first
const getMyServiceRequests = async (user: AuthUser, query: MyServiceRequestsQuery) => {
  const { page, limit, type, status } = query

  const where: Prisma.ServiceRequestWhereInput = {
    userId: user.id,
    ...(type && { type }),
    ...(status && { status }),
  }

  const [requests, total] = await Promise.all([
    prisma.serviceRequest.findMany({
      where,
      select: serviceRequestSelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.serviceRequest.count({ where }),
  ])

  return { requests, meta: { page, limit, total } }
}

/*
Cancels the user's own request while it's PENDING or APPROVED, which frees an approved meter.
A checkout still open for it is expired afterwards; one paid meanwhile changes nothing (the
webhook only applies APPROVED requests)
*/
const cancelServiceRequest = async (user: AuthUser, id: string) => {
  const request = await prisma.serviceRequest.findUnique({
    where: { id },
    select: { userId: true, status: true },
  })

  if (!request) {
    throw notFound()
  }

  if (request.userId !== user.id) {
    throw new AppError(httpStatus.FORBIDDEN, "This request isn't yours")
  }

  const { count } = await prisma.serviceRequest.updateMany({
    where: { id, status: { in: [...OPEN_STATUSES] } },
    data: { status: "CANCELLED" },
  })

  if (count === 0) {
    throw new AppError(
      httpStatus.CONFLICT,
      `This request is already ${request.status.toLowerCase()}`,
    )
  }

  await expireOpenCheckouts(id)

  return prisma.serviceRequest.findUniqueOrThrow({ where: { id }, select: serviceRequestSelect })
}

const getZoneServiceRequests = async (user: AuthUser, query: ZoneServiceRequestsQuery) => {
  const { page, limit, type, status, areaId, sortOrder } = query
  const zoneId = zoneScope(user, query.zoneId)

  const where: Prisma.ServiceRequestWhereInput = {
    ...(zoneId && { area: { feeder: { zoneId } } }),
    ...(areaId && { areaId }),
    ...(type && { type }),
    ...(status && { status }),
  }

  const [requests, total] = await Promise.all([
    prisma.serviceRequest.findMany({
      where,
      select: reviewServiceRequestSelect,
      orderBy: [{ createdAt: sortOrder }, { id: sortOrder }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.serviceRequest.count({ where }),
  ])

  return { requests, meta: { page, limit, total } }
}

// A PENDING request in the Zone Manager's zone
const findReviewable = async (user: AuthUser, id: string) => {
  const request = await prisma.serviceRequest.findUnique({
    where: { id },
    select: {
      type: true,
      status: true,
      customerId: true,
      reason: true,
      area: { select: { feeder: { select: { zoneId: true } } } },
    },
  })

  if (!request) {
    throw notFound()
  }

  if (request.area.feeder.zoneId !== managedZoneId(user)) {
    throw new AppError(httpStatus.FORBIDDEN, "This request isn't in your zone")
  }

  if (request.status !== "PENDING") {
    throw new AppError(
      httpStatus.CONFLICT,
      `This request is already ${request.status.toLowerCase()}`,
    )
  }

  return request
}

const changedMeanwhile = () =>
  new AppError(
    httpStatus.CONFLICT,
    "This request was just changed by someone else; refresh and try again",
  )

const meterError = (message: string) =>
  new AppError(httpStatus.CONFLICT, message, [{ path: "meterNumber", message }])

/*
The meter is free: no active customer and no approved request holds it. The advisory lock makes
two approvals with the same number take turns; the partial unique indexes back it up
*/
const assertMeterFree = async (tx: Prisma.TransactionClient, meterNumber: string) => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`meter:${meterNumber}`}))`

  const [customer, request] = await Promise.all([
    tx.customer.findFirst({ where: { meterNumber, endedAt: null }, select: { id: true } }),
    tx.serviceRequest.findFirst({
      where: { meterNumber, status: "APPROVED" },
      select: { id: true },
    }),
  ])

  if (customer) {
    throw meterError("This meter is on another connection")
  }

  if (request) {
    throw meterError("This meter is held by another approved request")
  }
}

/*
Approves a PENDING request in the Zone Manager's zone. A connection, move or meter change gets
the meter being installed and the fee for its type, and waits for payment (APPROVED). A
disconnection ends the customer at once (COMPLETED) and frees their meter
*/
const approveServiceRequest = async (
  user: AuthUser,
  id: string,
  { meterNumber }: ApproveServiceRequestPayload,
) => {
  const request = await findReviewable(user, id)
  const isDisconnection = request.type === "DISCONNECTION"

  if (isDisconnection && meterNumber) {
    throw new AppError(httpStatus.BAD_REQUEST, "A disconnection takes no meter number", [
      { path: "meterNumber", message: "Leave it out" },
    ])
  }

  if (!isDisconnection && !meterNumber) {
    throw new AppError(httpStatus.BAD_REQUEST, "Enter the meter being installed", [
      { path: "meterNumber", message: "Required" },
    ])
  }

  const fee = isDisconnection
    ? null
    : await prisma.serviceFee.findUnique({
        where: { type: request.type },
        select: { amount: true },
      })

  if (!isDisconnection && !fee) {
    throw new AppError(httpStatus.CONFLICT, "No fee is set for this request type")
  }

  const approved = await prisma.$transaction(async (tx) => {
    // Disconnecting takes this lock FOR UPDATE, so the connection can't end meanwhile
    if (
      request.customerId &&
      !(await lockActiveCustomer(tx, request.customerId, isDisconnection ? "UPDATE" : "SHARE"))
    ) {
      throw new AppError(httpStatus.CONFLICT, "This connection has already ended")
    }

    if (meterNumber) {
      await assertMeterFree(tx, meterNumber)
    }

    const { count } = await tx.serviceRequest.updateMany({
      where: { id, status: "PENDING" },
      data: isDisconnection
        ? { status: "COMPLETED", reviewedById: user.id }
        : {
            status: "APPROVED",
            meterNumber: meterNumber ?? null,
            fee: fee?.amount ?? null,
            reviewedById: user.id,
          },
    })

    if (count === 0) {
      throw changedMeanwhile()
    }

    await writeAuditLog(tx, {
      actorId: user.id,
      action: "SERVICE_REQUEST_APPROVED",
      entityType: "SERVICE_REQUEST",
      entityId: id,
      before: { status: "PENDING" },
      after: isDisconnection
        ? { status: "COMPLETED" }
        : { status: "APPROVED", meterNumber: meterNumber ?? null, fee: fee?.amount ?? null },
    })

    if (isDisconnection && request.customerId) {
      const endedAt = new Date()

      await tx.customer.update({
        where: { id: request.customerId },
        data: { endedAt, endReason: request.reason },
      })

      await writeAuditLog(tx, {
        actorId: user.id,
        action: "CUSTOMER_DISCONNECTED",
        entityType: "CUSTOMER",
        entityId: request.customerId,
        before: { endedAt: null },
        after: { endedAt: endedAt.toISOString(), endReason: request.reason },
      })
    }

    return tx.serviceRequest.findUniqueOrThrow({
      where: { id },
      select: reviewServiceRequestSelect,
    })
  })

  await sendServiceRequestEmail(
    id,
    approved.fee === null ? { kind: "COMPLETED" } : { kind: "APPROVED", fee: approved.fee },
  )

  return approved
}

const rejectServiceRequest = async (
  user: AuthUser,
  id: string,
  { reason }: RejectServiceRequestPayload,
) => {
  await findReviewable(user, id)

  const rejected = await prisma.$transaction(async (tx) => {
    const { count } = await tx.serviceRequest.updateMany({
      where: { id, status: "PENDING" },
      data: { status: "REJECTED", rejectReason: reason, reviewedById: user.id },
    })

    if (count === 0) {
      throw changedMeanwhile()
    }

    await writeAuditLog(tx, {
      actorId: user.id,
      action: "SERVICE_REQUEST_REJECTED",
      entityType: "SERVICE_REQUEST",
      entityId: id,
      before: { status: "PENDING" },
      after: { status: "REJECTED", rejectReason: reason },
    })

    return tx.serviceRequest.findUniqueOrThrow({
      where: { id },
      select: reviewServiceRequestSelect,
    })
  })

  await sendServiceRequestEmail(id, { kind: "REJECTED", reason })

  return rejected
}

export const serviceRequestService = {
  createServiceRequest,
  getMyServiceRequests,
  cancelServiceRequest,
  getZoneServiceRequests,
  approveServiceRequest,
  rejectServiceRequest,
}
