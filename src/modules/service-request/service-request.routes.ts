import { Router } from "express"

import { authenticate } from "../../middlewares/authenticate.js"
import { authorize } from "../../middlewares/authorize.js"
import { validate } from "../../middlewares/validate.js"
import { idParamsSchema } from "../../utils/id-params.js"
import { paymentController } from "../payment/payment.controller.js"
import { serviceRequestController } from "./service-request.controller.js"
import {
  approveServiceRequestSchema,
  createServiceRequestSchema,
  myServiceRequestsQuerySchema,
  rejectServiceRequestSchema,
  zoneServiceRequestsQuerySchema,
} from "./service-request.schema.js"

const router = Router()

router.use(authenticate)

// Create Service Request; any user but an admin for a connection, a customer for the rest (the service checks)
router.post(
  "/",
  validate(createServiceRequestSchema, "body"),
  serviceRequestController.createServiceRequest,
)

// Get My Service Requests
router.get(
  "/me",
  validate(myServiceRequestsQuerySchema, "query"),
  serviceRequestController.getMyServiceRequests,
)

// Get Zone Service Requests
router.get(
  "/",
  authorize("ZONE_MANAGER", "ADMIN"),
  validate(zoneServiceRequestsQuerySchema, "query"),
  serviceRequestController.getZoneServiceRequests,
)

// Cancel Service Request
router.patch(
  "/:id/cancel",
  validate(idParamsSchema, "params"),
  serviceRequestController.cancelServiceRequest,
)

// Pay Service Fee
router.post(
  "/:id/pay",
  validate(idParamsSchema, "params"),
  paymentController.createServiceRequestCheckout,
)

// Approve Service Request
router.patch(
  "/:id/approve",
  authorize("ZONE_MANAGER"),
  validate(idParamsSchema, "params"),
  validate(approveServiceRequestSchema, "body"),
  serviceRequestController.approveServiceRequest,
)

// Reject Service Request
router.patch(
  "/:id/reject",
  authorize("ZONE_MANAGER"),
  validate(idParamsSchema, "params"),
  validate(rejectServiceRequestSchema, "body"),
  serviceRequestController.rejectServiceRequest,
)

export const serviceRequestRouter = router
