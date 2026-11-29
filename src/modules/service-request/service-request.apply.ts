import type { Prisma } from "../../generated/prisma/client.js"
import { writeAuditLog } from "../../lib/audit.js"
import { sendMail } from "../../lib/mailer.js"
import { prisma } from "../../lib/prisma.js"
import { lockActiveCustomer } from "../../utils/lock-customer.js"
import { lockLiveRow } from "../../utils/lock-live-row.js"
import {
  type ServiceRequestEmail,
  serviceRequestEmailSubject,
  serviceRequestEmailTemplate,
} from "./service-request.emails.js"

/*
Applies an APPROVED request once its fee is paid, inside the payment's transaction: a connection
creates the customer, a move switches area, address and meter, a meter change the meter. Returns
false when the request is no longer APPROVED (cancelled or disconnected while the checkout was
open), so the payment stands without changing anything; a refund isn't built yet (plan step 27)
*/
export const applyPaidRequest = async (tx: Prisma.TransactionClient, serviceRequestId: string) => {
  const { count } = await tx.serviceRequest.updateMany({
    where: { id: serviceRequestId, status: "APPROVED" },
    data: { status: "COMPLETED" },
  })

  if (count === 0) {
    console.error(`Service request ${serviceRequestId} was paid but isn't approved any more`)
    return false
  }

  const request = await tx.serviceRequest.findUniqueOrThrow({
    where: { id: serviceRequestId },
    select: {
      type: true,
      userId: true,
      customerId: true,
      areaId: true,
      address: true,
      meterNumber: true,
    },
  })
  const { type, userId, customerId, areaId, address, meterNumber } = request

  if (!meterNumber) {
    throw new Error(`Service request ${serviceRequestId} was approved without a meter number`)
  }

  // Area deletes wait for this and then see the customer; they're refused while requests are open
  await lockLiveRow(tx, "areas", areaId, "SHARE")

  if (type === "CONNECTION" && address) {
    await tx.customer.create({ data: { userId, areaId, address, meterNumber } })
  } else if (customerId && (await lockActiveCustomer(tx, customerId, "SHARE"))) {
    await tx.customer.update({
      where: { id: customerId },
      data: type === "MOVE" && address ? { areaId, address, meterNumber } : { meterNumber },
    })
  }

  await writeAuditLog(tx, {
    actorId: null,
    action: "SERVICE_REQUEST_COMPLETED",
    entityType: "SERVICE_REQUEST",
    entityId: serviceRequestId,
    before: { status: "APPROVED" },
    after: { status: "COMPLETED" },
  })

  return true
}

/*
Emails the requester once a change is committed. A notification: a failure is logged and the
change stands
*/
export const sendServiceRequestEmail = async (
  serviceRequestId: string,
  email: ServiceRequestEmail,
) => {
  try {
    const { type, user } = await prisma.serviceRequest.findUniqueOrThrow({
      where: { id: serviceRequestId },
      select: { type: true, user: { select: { name: true, email: true } } },
    })

    await sendMail({
      to: user.email,
      subject: serviceRequestEmailSubject(type, email),
      html: serviceRequestEmailTemplate(user.name, type, email),
    })
  } catch (err) {
    console.error(`Email for service request ${serviceRequestId} failed`, err)
  }
}
