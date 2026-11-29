import { Router } from "express"

import { authenticate } from "../../middlewares/authenticate.js"
import { authorize } from "../../middlewares/authorize.js"
import { validate } from "../../middlewares/validate.js"
import { serviceFeeController } from "./service-fee.controller.js"
import { feeTypeParamsSchema, updateServiceFeeSchema } from "./service-fee.schema.js"

const router = Router()

// Get Service Fees
router.get("/", serviceFeeController.getServiceFees)

// Update Service Fee
router.patch(
  "/:type",
  authenticate,
  authorize("ADMIN"),
  validate(feeTypeParamsSchema, "params"),
  validate(updateServiceFeeSchema, "body"),
  serviceFeeController.updateServiceFee,
)

export const serviceFeeRouter = router
