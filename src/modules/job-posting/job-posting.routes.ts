import { Router } from "express"

import { authenticate } from "../../middlewares/authenticate.js"
import { authorize } from "../../middlewares/authorize.js"
import { validate } from "../../middlewares/validate.js"
import { idParamsSchema } from "../../utils/id-params.js"
import { applicationController } from "../application/application.controller.js"
import { postingApplicationRoutes } from "../application/application.routes.js"
import { postingApplicationsQuerySchema } from "../application/application.schema.js"
import { jobPostingController } from "./job-posting.controller.js"
import {
  createJobPostingSchema,
  jobPostingListQuerySchema,
  updateJobPostingSchema,
} from "./job-posting.schema.js"

const router = Router()

// Admins post every job and do all the hiring
const poster = [authenticate, authorize("ADMIN")]

// Get Job Postings
router.get("/", validate(jobPostingListQuerySchema, "query"), jobPostingController.getJobPostings)

// Get Applications To Review; per posting, before /:id so "to-review" isn't read as an id
router.get("/to-review", ...poster, jobPostingController.getToReview)

// Get Job Posting
router.get("/:id", validate(idParamsSchema, "params"), jobPostingController.getJobPosting)

// Create Job Posting
router.post(
  "/",
  ...poster,
  validate(createJobPostingSchema, "body"),
  jobPostingController.createJobPosting,
)

// Update Job Posting
router.patch(
  "/:id",
  ...poster,
  validate(idParamsSchema, "params"),
  validate(updateJobPostingSchema, "body"),
  jobPostingController.updateJobPosting,
)

// Delete Job Posting
router.delete(
  "/:id",
  ...poster,
  validate(idParamsSchema, "params"),
  jobPostingController.deleteJobPosting,
)

// Send Application Code, Verify Application Code and Apply; open to anyone who isn't an employee
router.use("/:id/applications", postingApplicationRoutes)

// Get Job Posting Applications; paid ones
router.get(
  "/:id/applications",
  ...poster,
  validate(idParamsSchema, "params"),
  validate(postingApplicationsQuerySchema, "query"),
  applicationController.getPostingApplications,
)

export const jobPostingRouter = router
