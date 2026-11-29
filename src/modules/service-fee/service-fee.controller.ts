import type { Request, Response } from "express"
import httpStatus from "http-status"

import { requestUser } from "../../utils/request-user.js"
import { sendResponse } from "../../utils/send-response.js"
import type { FeeTypeParams, UpdateServiceFeePayload } from "./service-fee.schema.js"
import { serviceFeeService } from "./service-fee.service.js"

const getServiceFees = async (_req: Request, res: Response) => {
  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Service fees fetched successfully",
    data: await serviceFeeService.getServiceFees(),
  })
}

const updateServiceFee = async (
  req: Request<FeeTypeParams, {}, UpdateServiceFeePayload>,
  res: Response,
) => {
  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Service fee updated successfully",
    data: await serviceFeeService.updateServiceFee(requestUser(req).id, req.params, req.body),
  })
}

export const serviceFeeController = { getServiceFees, updateServiceFee }
