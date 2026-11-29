import type { Request, Response } from "express"
import httpStatus from "http-status"

import { AppError } from "../../utils/app-error.js"
import type { IdParams } from "../../utils/id-params.js"
import { requestUser } from "../../utils/request-user.js"
import { sendResponse } from "../../utils/send-response.js"
import type {
  ApplyCodePayload,
  ApplyPayload,
  MyApplicationsQuery,
  PostingApplicationsQuery,
  StatusTokenParams,
  UpdateApplicationStatusPayload,
  VerifyApplyCodePayload,
} from "./application.schema.js"
import { applicationService } from "./application.service.js"

// Only for handlers behind uploadCv, which refuses a request without one
const requestCv = (req: Request<any, any, any, any>) => {
  if (!req.file) {
    throw new AppError(httpStatus.BAD_REQUEST, "Attach your CV as a PDF")
  }

  return req.file.buffer
}

const requestApplyCode = async (req: Request<IdParams, {}, ApplyCodePayload>, res: Response) => {
  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Code sent; check your email",
    data: await applicationService.requestApplyCode(req.params.id, req.body),
  })
}

const verifyApplyCode = async (
  req: Request<IdParams, {}, VerifyApplyCodePayload>,
  res: Response,
) => {
  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Email confirmed; fill in the application",
    data: await applicationService.verifyApplyCode(req.params.id, req.body),
  })
}

const apply = async (req: Request<IdParams, {}, ApplyPayload>, res: Response) => {
  sendResponse(res, {
    success: true,
    statusCode: httpStatus.CREATED,
    message: "Application saved; pay the fee to submit it",
    data: await applicationService.apply(req.user, req.params.id, req.body, requestCv(req)),
  })
}

const getMyApplications = async (req: Request, res: Response) => {
  const { applications, meta } = await applicationService.getMyApplications(
    requestUser(req),
    req.query as unknown as MyApplicationsQuery,
  )

  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Applications fetched successfully",
    data: applications,
    meta,
  })
}

const getApplicationStatus = async (req: Request<StatusTokenParams>, res: Response) => {
  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Application fetched successfully",
    data: await applicationService.getApplicationStatus(req.params.token),
  })
}

const getPostingApplications = async (req: Request<IdParams>, res: Response) => {
  const { applications, meta } = await applicationService.getPostingApplications(
    req.params.id,
    req.query as unknown as PostingApplicationsQuery,
  )

  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Applications fetched successfully",
    data: applications,
    meta,
  })
}

const updateApplicationStatus = async (
  req: Request<IdParams, {}, UpdateApplicationStatusPayload>,
  res: Response,
) => {
  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Application status updated successfully",
    data: await applicationService.updateApplicationStatus(
      requestUser(req),
      req.params.id,
      req.body,
    ),
  })
}

export const applicationController = {
  requestApplyCode,
  verifyApplyCode,
  apply,
  getMyApplications,
  getApplicationStatus,
  getPostingApplications,
  updateApplicationStatus,
}
