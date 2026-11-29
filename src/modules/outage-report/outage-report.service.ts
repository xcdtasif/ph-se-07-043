import httpStatus from "http-status"

import { Prisma } from "../../generated/prisma/client.js"
import { writeAuditLog } from "../../lib/audit.js"
import { bumpCache } from "../../lib/cache.js"
import { prisma } from "../../lib/prisma.js"
import { AppError } from "../../utils/app-error.js"
import { lockLiveRow } from "../../utils/lock-live-row.js"
import { managedZoneId } from "../../utils/managed-zone.js"
import type { AuthUser } from "../auth/auth.user.js"
import { activeOutage } from "../outage/outage.service.js"
import type {
  CreateReportPayload,
  DismissReportPayload,
  MyReportsQuery,
  ZoneReportsQuery,
} from "./outage-report.schema.js"

const reportSelect = {
  id: true,
  status: true,
  description: true,
  dismissReason: true,
  // The outage it's linked to; its status page is /outages/:id
  outageId: true,
  createdAt: true,
  updatedAt: true,
  area: { select: { id: true, name: true } },
} as const

// What a Zone Manager sees: who reported, and the area's feeder for triage
const zoneReportSelect = {
  ...reportSelect,
  area: {
    select: { id: true, name: true, feeder: { select: { id: true, name: true, code: true } } },
  },
  customer: { select: { meterNumber: true, user: { select: { name: true } } } },
} as const

// authorize("CUSTOMER") runs first, so the profile is there
const customerProfile = (user: AuthUser) => {
  if (!user.customer) {
    throw new AppError(httpStatus.FORBIDDEN, "Request a connection first")
  }

  return user.customer
}

/*
The area is the customer's current one. If the area is in an active outage the report joins it
(LINKED), once per customer per outage. Otherwise it's PENDING, one per customer per area: the
partial unique index decides, so two reports sent at once can't both get in
*/
const createReport = async (user: AuthUser, { description }: CreateReportPayload) => {
  const { id: customerId, areaId } = customerProfile(user)

  try {
    const report = await prisma.$transaction(async (tx) => {
      // Confirming locks the area FOR UPDATE, so this waits for it and then sees the outage
      if (!(await lockLiveRow(tx, "areas", areaId, "SHARE"))) {
        throw new AppError(httpStatus.CONFLICT, "Your area no longer exists")
      }

      const active = await tx.outageArea.findFirst({
        where: { areaId, outage: activeOutage },
        select: { outageId: true },
      })

      if (active) {
        // The customer's reports take turns, so two sent at once can't both join the outage
        await tx.$queryRaw`SELECT id FROM customers WHERE id = ${customerId} FOR UPDATE`

        const joined = await tx.outageReport.findFirst({
          where: { customerId, outageId: active.outageId },
          select: { id: true },
        })

        if (joined) {
          throw new AppError(httpStatus.CONFLICT, "You already reported this outage")
        }
      }

      return tx.outageReport.create({
        data: {
          customerId,
          areaId,
          description,
          ...(active && { status: "LINKED", outageId: active.outageId }),
        },
        select: reportSelect,
      })
    })

    // The outage's report count changed
    if (report.outageId) {
      await bumpCache("outages")
    }

    return report
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new AppError(httpStatus.CONFLICT, "You already have a pending report for this area")
    }

    throw err
  }
}

const getMyReports = async (user: AuthUser, { page, limit, status }: MyReportsQuery) => {
  const where: Prisma.OutageReportWhereInput = {
    customerId: customerProfile(user).id,
    ...(status && { status }),
  }

  const [reports, total] = await Promise.all([
    prisma.outageReport.findMany({
      where,
      select: reportSelect,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.outageReport.count({ where }),
  ])

  return { reports, meta: { page, limit, total } }
}

const getZoneReports = async (user: AuthUser, query: ZoneReportsQuery) => {
  const { page, limit, status, areaId, sortOrder } = query

  const where: Prisma.OutageReportWhereInput = {
    area: { feeder: { zoneId: managedZoneId(user) } },
    ...(status && { status }),
    ...(areaId && { areaId }),
  }

  const [reports, total] = await Promise.all([
    prisma.outageReport.findMany({
      where,
      select: zoneReportSelect,
      orderBy: [{ createdAt: sortOrder }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.outageReport.count({ where }),
  ])

  return { reports, meta: { page, limit, total } }
}

const dismissReport = async (user: AuthUser, id: string, { reason }: DismissReportPayload) => {
  const zoneId = managedZoneId(user)

  const report = await prisma.outageReport.findUnique({
    where: { id },
    select: { status: true, area: { select: { feeder: { select: { zoneId: true } } } } },
  })

  if (!report) {
    throw new AppError(httpStatus.NOT_FOUND, "Report not found")
  }

  if (report.area.feeder.zoneId !== zoneId) {
    throw new AppError(httpStatus.FORBIDDEN, "This report isn't in your zone")
  }

  // Conditional, so a report linked to an outage or dismissed meanwhile is left alone
  const count = await prisma.$transaction(async (tx) => {
    const { count } = await tx.outageReport.updateMany({
      where: { id, status: "PENDING" },
      data: { status: "DISMISSED", dismissReason: reason, dismissedById: user.id },
    })

    if (count > 0) {
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "OUTAGE_REPORT_DISMISSED",
        entityType: "OUTAGE_REPORT",
        entityId: id,
        before: { status: "PENDING" },
        after: { status: "DISMISSED", dismissReason: reason },
      })
    }

    return count
  })

  if (count === 0) {
    const { status } = await prisma.outageReport.findUniqueOrThrow({
      where: { id },
      select: { status: true },
    })

    throw new AppError(
      httpStatus.CONFLICT,
      status === "DISMISSED"
        ? "Report is already dismissed"
        : "This report is linked to an outage and can't be dismissed",
    )
  }

  return prisma.outageReport.findUniqueOrThrow({ where: { id }, select: zoneReportSelect })
}

export const outageReportService = { createReport, getMyReports, getZoneReports, dismissReport }
