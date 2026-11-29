import { Router } from "express"

import { authenticate } from "../../middlewares/authenticate.js"
import { authorize } from "../../middlewares/authorize.js"
import { validate } from "../../middlewares/validate.js"
import { idParamsSchema } from "../../utils/id-params.js"
import { employeeController } from "./employee.controller.js"
import { employeeListQuerySchema } from "./employee.schema.js"

const router = Router()

router.use(authenticate)

// Get Employees; a Zone Manager sees their zone's technicians, to assign them
router.get(
  "/",
  authorize("ZONE_MANAGER", "ADMIN"),
  validate(employeeListQuerySchema, "query"),
  employeeController.getEmployees,
)

// End Employment
router.delete(
  "/:id",
  authorize("ADMIN"),
  validate(idParamsSchema, "params"),
  employeeController.endEmployment,
)

export const employeeRouter = router
