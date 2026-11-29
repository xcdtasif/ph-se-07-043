import type { Request, Response } from "express"
import httpStatus from "http-status"

import type { IdParams } from "../../utils/id-params.js"
import { requestUser } from "../../utils/request-user.js"
import { sendResponse } from "../../utils/send-response.js"
import type {
  ApproveServiceRequestPayload,
  CreateServiceRequestPayload,
  MyServiceRequestsQuery,
  RejectServiceRequestPayload,
  ZoneServiceRequestsQuery,
} from "./service-request.schema.js"
import { serviceRequestService } from "./service-request.service.js"

const createServiceRequest = async (
  req: Request<{}, {}, CreateServiceRequestPayload>,
  res: Response,
) => {
  sendResponse(res, {
    success: true,
    statusCode: httpStatus.CREATED,
    message: "Service request sent successfully",
    data: await serviceRequestService.createServiceRequest(requestUser(req), req.body),
  })
}

const getMyServiceRequests = async (req: Request, res: Response) => {
  const { requests, meta } = await serviceRequestService.getMyServiceRequests(
    requestUser(req),
    req.query as unknown as MyServiceRequestsQuery,
  )

  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Service requests fetched successfully",
    data: requests,
    meta,
  })
}

const cancelServiceRequest = async (req: Request<IdParams>, res: Response) => {
  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Service request cancelled successfully",
    data: await serviceRequestService.cancelServiceRequest(requestUser(req), req.params.id),
  })
}

const getZoneServiceRequests = async (req: Request, res: Response) => {
  const { requests, meta } = await serviceRequestService.getZoneServiceRequests(
    requestUser(req),
    req.query as unknown as ZoneServiceRequestsQuery,
  )

  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Service requests fetched successfully",
    data: requests,
    meta,
  })
}

const approveServiceRequest = async (
  req: Request<IdParams, {}, ApproveServiceRequestPayload>,
  res: Response,
) => {
  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Service request approved successfully",
    data: await serviceRequestService.approveServiceRequest(
      requestUser(req),
      req.params.id,
      req.body,
    ),
  })
}

const rejectServiceRequest = async (
  req: Request<IdParams, {}, RejectServiceRequestPayload>,
  res: Response,
) => {
  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Service request rejected successfully",
    data: await serviceRequestService.rejectServiceRequest(
      requestUser(req),
      req.params.id,
      req.body,
    ),
  })
}

export const serviceRequestController = {
  createServiceRequest,
  getMyServiceRequests,
  cancelServiceRequest,
  getZoneServiceRequests,
  approveServiceRequest,
  rejectServiceRequest,
}
