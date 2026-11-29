import httpStatus from "http-status"
import jwt from "jsonwebtoken"
import type { StringValue } from "ms"
import z from "zod"

import { EmployeeRole } from "../generated/prisma/enums.js"
import { AppError } from "./app-error.js"

const ALGORITHM = "HS256"

/*
tokenVersion is copied from the user at sign-in. Logout and password reset bump the user's
tokenVersion, which makes every token issued before that stop working
*/
const tokenPayloadSchema = z.object({
  userId: z.string(),
  tokenVersion: z.number().int(),
  /*
  Access tokens only: the employee role at sign-in, null for anyone else, so the frontend can send
  a user away from another role's pages without asking. Nothing here trusts it: authenticate reads
  the user, role included, from the database on every request
  */
  role: z.enum(EmployeeRole).nullable().optional(),
})

type TokenPayload = z.output<typeof tokenPayloadSchema>

const createToken = (payload: TokenPayload, secret: string, expiresIn: StringValue): string =>
  jwt.sign(payload, secret, { algorithm: ALGORITHM, expiresIn })

const verifyToken = (token: string, secret: string): TokenPayload => {
  try {
    const decoded = jwt.verify(token, secret, { algorithms: [ALGORITHM] })

    return tokenPayloadSchema.parse(decoded)
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw new AppError(httpStatus.UNAUTHORIZED, "Token expired")
    }

    throw new AppError(httpStatus.UNAUTHORIZED, "Invalid token")
  }
}

export const jwtUtils = { createToken, verifyToken }
