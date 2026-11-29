import httpStatus from "http-status"
import jwt from "jsonwebtoken"
import z from "zod"

import { env } from "../../config/env.js"
import { AppError } from "../../utils/app-error.js"

// Long enough to fill in the form and find a CV; the code itself lasts 10 minutes
export const APPLY_TOKEN_TTL_SECONDS = 60 * 60

/*
A key of its own, derived from the access-token secret, so an apply token can never pass as a
session token or the other way round
*/
const secret = () => `${env.JWT_ACCESS_SECRET}:apply`

const payloadSchema = z.object({ email: z.string(), jobPostingId: z.string() })

// Proof that a visitor confirmed `email` for this posting with an emailed code
export const signApplyToken = (email: string, jobPostingId: string) =>
  jwt.sign({ email, jobPostingId }, secret(), {
    algorithm: "HS256",
    expiresIn: APPLY_TOKEN_TTL_SECONDS,
  })

// The confirmed email, if the token is valid and for this posting
export const verifyApplyToken = (token: string, jobPostingId: string) => {
  try {
    const payload = payloadSchema.parse(jwt.verify(token, secret(), { algorithms: ["HS256"] }))

    if (payload.jobPostingId === jobPostingId) {
      return payload.email
    }
  } catch {
    // Expired, tampered or for another posting: all mean confirming again
  }

  throw new AppError(
    httpStatus.UNAUTHORIZED,
    "Your email confirmation expired; confirm your email again",
    [{ path: "applicationToken", message: "Confirm your email again" }],
  )
}
