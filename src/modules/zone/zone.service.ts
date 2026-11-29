import httpStatus from "http-status"

import { auditChanges, writeAuditLog } from "../../lib/audit.js"
import { bumpCache, cached } from "../../lib/cache.js"
import { prisma } from "../../lib/prisma.js"
import { AppError } from "../../utils/app-error.js"
import { lockLiveRow } from "../../utils/lock-live-row.js"
import type { CreateZonePayload, UpdateZonePayload } from "./zone.schema.js"

const zoneSelect = { id: true, name: true, code: true } as const

const zoneNotFound = () => new AppError(httpStatus.NOT_FOUND, "Zone not found")

// The partial unique index still guards a race; this gives the usual case a clear message
const assertCodeFree = async (code: string, exceptId?: string) => {
  const zone = await prisma.zone.findFirst({
    where: { code, deletedAt: null, ...(exceptId && { id: { not: exceptId } }) },
    select: { id: true },
  })

  if (zone) {
    throw new AppError(httpStatus.CONFLICT, "This zone code is already in use", [
      { path: "code", message: "Already in use" },
    ])
  }
}

const getAllZones = () =>
  cached("grid", "zones", () =>
    prisma.zone.findMany({
      where: { deletedAt: null },
      select: zoneSelect,
      orderBy: { name: "asc" },
    }),
  )

const createZone = async (adminId: string, payload: CreateZonePayload) => {
  await assertCodeFree(payload.code)

  const zone = await prisma.$transaction(async (tx) => {
    const created = await tx.zone.create({ data: payload, select: zoneSelect })

    await writeAuditLog(tx, {
      actorId: adminId,
      action: "ZONE_CREATED",
      entityType: "ZONE",
      entityId: created.id,
      after: { name: created.name, code: created.code },
    })

    return created
  })
  await bumpCache("grid")

  return zone
}

const updateZone = async (adminId: string, id: string, { name, code }: UpdateZonePayload) => {
  const zone = await prisma.zone.findFirst({ where: { id, deletedAt: null }, select: zoneSelect })

  if (!zone) {
    throw zoneNotFound()
  }

  if (code) {
    await assertCodeFree(code, id)
  }

  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.zone.update({
      where: { id, deletedAt: null },
      data: { ...(name && { name }), ...(code && { code }) },
      select: zoneSelect,
    })
    const changes = auditChanges(zone, { name, code })

    if (changes) {
      await writeAuditLog(tx, {
        actorId: adminId,
        action: "ZONE_UPDATED",
        entityType: "ZONE",
        entityId: id,
        ...changes,
      })
    }

    return saved
  })
  await bumpCache("grid", "schedules", "outages", "jobs")

  return updated
}

const deleteZone = async (adminId: string, id: string) => {
  await prisma.$transaction(async (tx) => {
    if (!(await lockLiveRow(tx, "zones", id, "UPDATE"))) {
      throw zoneNotFound()
    }

    const feeders = await tx.feeder.count({ where: { zoneId: id, deletedAt: null } })

    if (feeders > 0) {
      throw new AppError(httpStatus.CONFLICT, "Delete this zone's feeders first")
    }

    const employees = await tx.employee.count({ where: { zoneId: id, endedAt: null } })

    if (employees > 0) {
      throw new AppError(httpStatus.CONFLICT, "End this zone's employments first")
    }

    // Posting a job locks the zone FOR SHARE, so none can be added while this checks
    const postings = await tx.jobPosting.count({ where: { zoneId: id, deletedAt: null } })

    if (postings > 0) {
      throw new AppError(httpStatus.CONFLICT, "Delete this zone's job postings first")
    }

    const zone = await tx.zone.update({
      where: { id },
      data: { deletedAt: new Date() },
      select: { ...zoneSelect, deletedAt: true },
    })

    await writeAuditLog(tx, {
      actorId: adminId,
      action: "ZONE_DELETED",
      entityType: "ZONE",
      entityId: id,
      before: { name: zone.name, code: zone.code, deletedAt: null },
      after: { deletedAt: zone.deletedAt?.toISOString() ?? null },
    })
  })
  await bumpCache("grid", "schedules", "outages")
}

export const zoneService = { getAllZones, createZone, updateZone, deleteZone }
