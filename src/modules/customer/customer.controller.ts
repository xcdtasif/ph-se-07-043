import type { Request, Response } from "express"
import httpStatus from "http-status"

import type { IdParams } from "../../utils/id-params.js"
import { requestUser } from "../../utils/request-user.js"
import { sendResponse } from "../../utils/send-response.js"
import type {
  CorrectAddressPayload,
  CustomerListQuery,
  DisconnectCustomerPayload,
} from "./customer.schema.js"
import { customerService } from "./customer.service.js"

const getCustomers = async (req: Request, res: Response) => {
  const { customers, meta } = await customerService.getCustomers(
    requestUser(req),
    req.query as unknown as CustomerListQuery,
  )

  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Customers fetched successfully",
    data: customers,
    meta,
  })
}

const correctAddress = async (req: Request<IdParams, {}, CorrectAddressPayload>, res: Response) => {
  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Address corrected successfully",
    data: await customerService.correctAddress(requestUser(req), req.params.id, req.body),
  })
}

const disconnectCustomer = async (
  req: Request<IdParams, {}, DisconnectCustomerPayload>,
  res: Response,
) => {
  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Customer disconnected successfully",
    data: await customerService.disconnectCustomer(requestUser(req), req.params.id, req.body),
  })
}

export const customerController = { getCustomers, correctAddress, disconnectCustomer }
