import { Router } from "express"

import { authenticate, optionalAuthenticate } from "../../middlewares/authenticate.js"
import { authorize } from "../../middlewares/authorize.js"
import { byIpAndEmail, rateLimit } from "../../middlewares/rate-limit.js"
import { uploadCv } from "../../middlewares/upload-cv.js"
import { validate } from "../../middlewares/validate.js"
import { verifyTurnstile } from "../../middlewares/verify-turnstile.js"
import { idParamsSchema } from "../../utils/id-params.js"
import { paymentController } from "../payment/payment.controller.js"
import { applicationController } from "./application.controller.js"
import {
  applyCodeSchema,
  applySchema,
  myApplicationsQuerySchema,
  statusTokenParamsSchema,
  updateApplicationStatusSchema,
  verifyApplyCodeSchema,
} from "./application.schema.js"

const router = Router()

// Get My Applications
router.get(
  "/me",
  authenticate,
  validate(myApplicationsQuerySchema, "query"),
  applicationController.getMyApplications,
)

// Get Application Status; the status link's secret is the only key
router.get(
  "/status/:token",
  validate(statusTokenParamsSchema, "params"),
  applicationController.getApplicationStatus,
)

// Pay Application Fee
router.post(
  "/status/:token/pay",
  rateLimit({ prefix: "apply-pay", limit: 20, window: "1 h" }),
  validate(statusTokenParamsSchema, "params"),
  paymentController.createCheckout,
)

// Update Application Status
router.patch(
  "/:id/status",
  authenticate,
  authorize("ADMIN"),
  validate(idParamsSchema, "params"),
  validate(updateApplicationStatusSchema, "body"),
  applicationController.updateApplicationStatus,
)

export const applicationRouter = router

// Mounted under /job-postings/:id/applications
export const postingApplicationRoutes = Router({ mergeParams: true })

// Send Application Code; a visitor's step 1
postingApplicationRoutes.post(
  "/otp",
  rateLimit({ prefix: "apply-otp", limit: 5, window: "1 h", key: byIpAndEmail }),
  verifyTurnstile,
  validate(idParamsSchema, "params"),
  validate(applyCodeSchema, "body"),
  applicationController.requestApplyCode,
)

// Verify Application Code; a visitor's step 2
postingApplicationRoutes.post(
  "/verify",
  rateLimit({ prefix: "apply-verify", limit: 10, window: "10 m", key: byIpAndEmail }),
  validate(idParamsSchema, "params"),
  validate(verifyApplyCodeSchema, "body"),
  applicationController.verifyApplyCode,
)

/*
Apply: a logged-in user, or a visitor with the token from step 2. Limited per IP before the CV is
read, so a refused request costs no upload
*/
postingApplicationRoutes.post(
  "/",
  rateLimit({ prefix: "apply", limit: 20, window: "1 h" }),
  optionalAuthenticate,
  validate(idParamsSchema, "params"),
  uploadCv,
  validate(applySchema, "body"),
  applicationController.apply,
)
