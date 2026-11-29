import httpStatus from "http-status"

import { writeAuditLog } from "../../lib/audit.js"
import { prisma } from "../../lib/prisma.js"
import { AppError } from "../../utils/app-error.js"
import type { FeeTypeParams, UpdateServiceFeePayload } from "./service-fee.schema.js"

const feeSelect = { type: true, amount: true, updatedAt: true } as const

// Every fee, in the order the types are declared
const getServiceFees = () =>
  prisma.serviceFee.findMany({ select: feeSelect, orderBy: { type: "asc" } })

// Applies to requests approved from now on; approved ones keep the fee they were given
const updateServiceFee = async (
  adminId: string,
  { type }: FeeTypeParams,
  { amount }: UpdateServiceFeePayload,
) =>
  prisma.$transaction(async (tx) => {
    const current = await tx.serviceFee.findUnique({
      where: { type },
      select: { id: true, amount: true },
    })

    if (!current) {
      throw new AppError(httpStatus.NOT_FOUND, "No fee is set for this type")
    }

    const updated = await tx.serviceFee.update({
      where: { type },
      data: { amount, updatedById: adminId },
      select: feeSelect,
    })

    await writeAuditLog(tx, {
      actorId: adminId,
      action: "SERVICE_FEE_CHANGED",
      entityType: "SERVICE_FEE",
      entityId: current.id,
      before: { type, amount: current.amount },
      after: { type, amount },
    })

    return updated
  })

export const serviceFeeService = { getServiceFees, updateServiceFee }
