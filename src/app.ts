import cors from "cors"
import express from "express"
import type { Application } from "express"
import helmet from "helmet"
import httpStatus from "http-status"

import { env } from "./config/env.js"
import { errorHandler } from "./middlewares/error-handler.js"
import { notFound } from "./middlewares/not-found.js"
import { rateLimit } from "./middlewares/rate-limit.js"
import { adminRouter } from "./modules/admin/admin.routes.js"
import { analyticsRouter } from "./modules/analytics/analytics.routes.js"
import { applicationRouter } from "./modules/application/application.routes.js"
import { areaRouter } from "./modules/area/area.routes.js"
import { authRouter } from "./modules/auth/auth.routes.js"
import { customerRouter } from "./modules/customer/customer.routes.js"
import { employeeRouter } from "./modules/employee/employee.routes.js"
import { feederRouter } from "./modules/feeder/feeder.routes.js"
import { jobPostingRouter } from "./modules/job-posting/job-posting.routes.js"
import { outageReportRouter } from "./modules/outage-report/outage-report.routes.js"
import { outageRouter } from "./modules/outage/outage.routes.js"
import {
  adminPaymentRouter,
  paymentRouter,
  stripeWebhookRouter,
} from "./modules/payment/payment.routes.js"
import { scheduleRouter } from "./modules/schedule/schedule.routes.js"
import { serviceFeeRouter } from "./modules/service-fee/service-fee.routes.js"
import { serviceRequestRouter } from "./modules/service-request/service-request.routes.js"
import { adminUserRouter } from "./modules/user/user.admin.routes.js"
import { userRouter } from "./modules/user/user.routes.js"
import { zoneRouter } from "./modules/zone/zone.routes.js"
import "./types/express.js"
import { sendResponse } from "./utils/send-response.js"

const app: Application = express()

// Vercel's proxy is one hop in front of the app, so req.ip is the client's address
app.set("trust proxy", 1)

app.use(helmet())
app.use(cors({ origin: env.CLIENT_URL }))
// Before the rate limit, whose per-IP count Stripe's retries could hit, and before JSON parsing
app.use("/api/v1/stripe/webhook", stripeWebhookRouter)

app.use(rateLimit({ prefix: "global", limit: 100, window: "1 m" }))
app.use(express.json())

app.get("/api/v1/health", (_req, res) => {
  sendResponse(res, { success: true, statusCode: httpStatus.OK, message: "Server is running" })
})

// Auth
app.use("/api/v1/auth", authRouter)

// User
app.use("/api/v1/users", userRouter)

// Customer
app.use("/api/v1/customers", customerRouter)
app.use("/api/v1/service-requests", serviceRequestRouter)
app.use("/api/v1/service-fees", serviceFeeRouter)

// Grid
app.use("/api/v1/zones", zoneRouter)
app.use("/api/v1/feeders", feederRouter)
app.use("/api/v1/areas", areaRouter)

// Schedule
app.use("/api/v1/schedules", scheduleRouter)

// Outage
app.use("/api/v1/outage-reports", outageReportRouter)
app.use("/api/v1/outages", outageRouter)

// Employee
app.use("/api/v1/employees", employeeRouter)

// Hiring
app.use("/api/v1/job-postings", jobPostingRouter)
app.use("/api/v1/applications", applicationRouter)

// Payment
app.use("/api/v1/payments", paymentRouter)

// Analytics
app.use("/api/v1/analytics", analyticsRouter)

// Admin
app.use("/api/v1/admin/users", adminUserRouter)
app.use("/api/v1/admin/payments", adminPaymentRouter)
app.use("/api/v1/admin", adminRouter)

app.use(notFound)
app.use(errorHandler)

export default app
