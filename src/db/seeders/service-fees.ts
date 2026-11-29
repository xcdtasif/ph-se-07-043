import { prisma } from "../../lib/prisma.js"
import { logCount } from "../utils/log-count.js"

// The migration adds these too; the seed puts them back after db:delete
const FEES = [
  { type: "CONNECTION", amount: 1500 },
  { type: "MOVE", amount: 1000 },
  { type: "METER_CHANGE", amount: 800 },
] as const

// Safe to run again: a type that already has a fee keeps it
export const seedServiceFees = async () => {
  const { count } = await prisma.serviceFee.createMany({ data: [...FEES], skipDuplicates: true })

  logCount(count, "service fee", "service fees", "seeded")
}
