import type { EmployeeRole } from "../../generated/prisma/enums.js"
import { prisma } from "../../lib/prisma.js"
import { authUtils } from "../../modules/auth/auth.utils.js"
import { logCount } from "./log-count.js"

// Every seed user except Admin 01 logs in with this; the frontend's demo buttons send it too
const SEED_PASSWORD = "1a2s3d4f"

type SeedUser = {
  name: string
  email: string
  isBanned?: boolean
  phone?: string
  // Their connection: the meter at an address in this area
  customer?: { areaName: string; address: string; meterNumber: string }
  employee?: { role: EmployeeRole; zoneCode: string }
}

// Creates the users whose email isn't taken yet, with their customer and employee rows if they have them
export const seedUsers = async (users: SeedUser[], singular: string, plural: string) => {
  const existing = await prisma.user.findMany({
    where: { email: { in: users.map((user) => user.email) } },
    select: { email: true },
  })
  const existingEmails = new Set(existing.map((user) => user.email))
  const missing = users.filter((user) => !existingEmails.has(user.email))

  if (missing.length === 0) {
    logCount(0, singular, plural, "seeded")
    return
  }

  const [zones, areas] = await Promise.all([
    prisma.zone.findMany({ where: { deletedAt: null }, select: { id: true, code: true } }),
    // Seed area names are unique across feeders, so the name is enough to find one
    prisma.area.findMany({ where: { deletedAt: null }, select: { id: true, name: true } }),
  ])
  const zoneIds = new Map(zones.map((zone) => [zone.code, zone.id]))
  const areaIds = new Map(areas.map((area) => [area.name, area.id]))
  const password = await authUtils.hashPassword(SEED_PASSWORD)

  for (const { customer, employee, ...user } of missing) {
    let customerRow
    if (customer) {
      const areaId = areaIds.get(customer.areaName)
      if (!areaId) {
        throw new Error(`Area ${customer.areaName} not found; seed the grid first`)
      }
      customerRow = {
        create: { areaId, address: customer.address, meterNumber: customer.meterNumber },
      }
    }

    let employees
    if (employee) {
      const zoneId = zoneIds.get(employee.zoneCode)
      if (!zoneId) {
        throw new Error(`Zone ${employee.zoneCode} not found; seed the grid first`)
      }
      employees = { create: { role: employee.role, zoneId } }
    }

    await prisma.user.create({
      data: {
        ...user,
        password,
        ...(customerRow && { customers: customerRow }),
        ...(employees && { employees }),
      },
    })
  }

  logCount(missing.length, singular, plural, "seeded")
}
