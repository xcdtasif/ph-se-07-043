import { createHash, randomInt, timingSafeEqual } from "crypto"

import httpStatus from "http-status"

import { AppError } from "../utils/app-error.js"
import { sendMail } from "./mailer.js"
import { redis } from "./redis.js"

/*
Emailed 6-digit codes, shared by signup, password reset and job applications: a code lives 10
minutes in Redis as a hash under the caller's key, and five wrong tries cancel it
*/
export const OTP_TTL_SECONDS = 10 * 60
const MAX_OTP_ATTEMPTS = 5

// What waits in Redis for the code: at least its hash, plus whatever the step needs afterwards
type Pending = { otpHash: string }

export const attemptsKey = (key: string) => `${key}:attempts`

const hashOtp = (otp: string) => createHash("sha256").update(otp).digest()

export const createOtp = () => {
  const otp = randomInt(0, 1_000_000).toString().padStart(6, "0")

  return { otp, otpHash: hashOtp(otp).toString("hex") }
}

/*
Saves the pending code for 10 minutes (replacing an older one and its attempts), then emails it.
The code is only useful if the email arrives, so a failed send removes it again
*/
export const saveAndSendCode = async (
  key: string,
  pending: Pending,
  mail: { to: string; subject: string; html: string },
  failMessage: string,
) => {
  await redis.set(key, pending, { ex: OTP_TTL_SECONDS })
  await redis.del(attemptsKey(key))

  try {
    await sendMail(mail)
  } catch (error) {
    console.error(`Sending "${mail.subject}" failed:`, error)
    await redis.del(key)
    throw new AppError(httpStatus.BAD_GATEWAY, failMessage)
  }
}

/*
Throws unless `otp` matches. Counted before comparing, and atomically, so parallel guesses can't
exceed the limit. The last wrong try deletes the pending code; `restart` says what to do next
*/
export const checkOtp = async (key: string, otp: string, otpHash: string, restart: string) => {
  const [attempts] = await redis
    .pipeline()
    .incr(attemptsKey(key))
    .expire(attemptsKey(key), OTP_TTL_SECONDS)
    .exec<[number, number]>()

  if (attempts > MAX_OTP_ATTEMPTS) {
    await redis.del(key, attemptsKey(key))
    throw new AppError(httpStatus.BAD_REQUEST, `Too many wrong codes, ${restart}`)
  }

  if (!timingSafeEqual(hashOtp(otp), Buffer.from(otpHash, "hex"))) {
    const left = MAX_OTP_ATTEMPTS - attempts

    if (left === 0) {
      await redis.del(key, attemptsKey(key))
      throw new AppError(httpStatus.BAD_REQUEST, `Wrong code, ${restart}`)
    }

    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Wrong code, ${left} ${left === 1 ? "try" : "tries"} left`,
    )
  }
}
