import { env } from "../config/env.js"
import { deletePdf } from "../lib/cloudinary.js"
import { prisma } from "../lib/prisma.js"
import { logCount } from "./utils/log-count.js"
import { SAMPLE_CV_ID } from "./utils/sample-cv.js"

/*
Best effort: a CV that can't be deleted stays in Cloudinary instead of failing the script. Only
takes CVs this database's applications had, since the folder can hold another database's files
*/
const deleteCvs = async (publicIds: string[]) => {
  const results = await Promise.allSettled(publicIds.map(deletePdf))
  const failed = results.filter((result) => result.status === "rejected")

  for (const { reason } of failed) {
    console.error("Deleting a CV failed:", reason)
  }

  logCount(publicIds.length - failed.length, "CV", "CVs", "deleted")
}

const deleteAll = async () => {
  if (env.NODE_ENV === "production") {
    throw new Error("Refusing to delete data when NODE_ENV is production")
  }

  /*
  Order follows the foreign keys: children are deleted before their parents.
  Not run in a transaction: deleting is safe to repeat if it fails halfway.
  */
  const auditLogs = await prisma.auditLog.deleteMany()
  logCount(auditLogs.count, "audit log", "audit logs", "deleted")

  const reports = await prisma.outageReport.deleteMany()
  logCount(reports.count, "outage report", "outage reports", "deleted")

  const outageAreas = await prisma.outageArea.deleteMany()
  logCount(outageAreas.count, "outage area", "outage areas", "deleted")

  const outages = await prisma.outage.deleteMany()
  logCount(outages.count, "outage", "outages", "deleted")

  const slots = await prisma.loadSheddingSlot.deleteMany()
  logCount(slots.count, "load shedding slot", "load shedding slots", "deleted")

  // Before applications, since a hired employee points to theirs
  const employees = await prisma.employee.deleteMany()
  logCount(employees.count, "employee", "employees", "deleted")

  const payments = await prisma.payment.deleteMany()
  logCount(payments.count, "payment", "payments", "deleted")

  const serviceRequests = await prisma.serviceRequest.deleteMany()
  logCount(serviceRequests.count, "service request", "service requests", "deleted")

  const serviceFees = await prisma.serviceFee.deleteMany()
  logCount(serviceFees.count, "service fee", "service fees", "deleted")

  // Read before their rows go. Every seeded application shares the sample CV, so that one stays
  const cvs = await prisma.application.findMany({
    where: { NOT: { cvPublicId: { endsWith: SAMPLE_CV_ID } } },
    select: { cvPublicId: true },
  })
  const applications = await prisma.application.deleteMany()
  logCount(applications.count, "application", "applications", "deleted")
  await deleteCvs(cvs.map(({ cvPublicId }) => cvPublicId))

  const postings = await prisma.jobPosting.deleteMany()
  logCount(postings.count, "job posting", "job postings", "deleted")

  const customers = await prisma.customer.deleteMany()
  logCount(customers.count, "customer", "customers", "deleted")

  const users = await prisma.user.deleteMany()
  logCount(users.count, "user", "users", "deleted")

  const areas = await prisma.area.deleteMany()
  logCount(areas.count, "area", "areas", "deleted")

  const feeders = await prisma.feeder.deleteMany()
  logCount(feeders.count, "feeder", "feeders", "deleted")

  const zones = await prisma.zone.deleteMany()
  logCount(zones.count, "zone", "zones", "deleted")
}

try {
  await deleteAll()
} catch (error) {
  console.error("Deleting data failed:", error)
  process.exitCode = 1
} finally {
  await prisma.$disconnect()
}
