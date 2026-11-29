import { Router } from "express"

import { authenticate } from "../../middlewares/authenticate.js"
import { authorize } from "../../middlewares/authorize.js"
import { validate } from "../../middlewares/validate.js"
import { idParamsSchema } from "../../utils/id-params.js"
import { customerController } from "./customer.controller.js"
import {
  correctAddressSchema,
  customerListQuerySchema,
  disconnectCustomerSchema,
} from "./customer.schema.js"

const router = Router()

router.use(authenticate)

// Get Customers
router.get(
  "/",
  authorize("ZONE_MANAGER", "ADMIN"),
  validate(customerListQuerySchema, "query"),
  customerController.getCustomers,
)

// Correct Address
router.patch(
  "/:id/address",
  authorize("ZONE_MANAGER"),
  validate(idParamsSchema, "params"),
  validate(correctAddressSchema, "body"),
  customerController.correctAddress,
)

// Disconnect Customer
router.patch(
  "/:id/disconnect",
  authorize("ZONE_MANAGER"),
  validate(idParamsSchema, "params"),
  validate(disconnectCustomerSchema, "body"),
  customerController.disconnectCustomer,
)

export const customerRouter = router
