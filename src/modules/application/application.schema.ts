import z from "zod"

import { ApplicationStatus } from "../../generated/prisma/enums.js"
import { pagingShape } from "../../utils/paging-schema.js"
import { phoneSchema } from "../../utils/phone-schema.js"
import { nameSchema } from "../user/user.schema.js"

const emailSchema = z.string().trim().toLowerCase().pipe(z.email())

// Step 1 for a visitor: the email to send a code to (turnstileToken is checked and stripped first)
export const applyCodeSchema = z.strictObject({
  email: emailSchema,
})

export type ApplyCodePayload = z.output<typeof applyCodeSchema>

// Step 2: the code, which returns the application token
export const verifyApplyCodeSchema = z.strictObject({
  email: emailSchema,
  otp: z.string().regex(/^\d{6}$/, { error: "OTP must be 6 digits" }),
})

export type VerifyApplyCodePayload = z.output<typeof verifyApplyCodeSchema>

/*
The form, with the CV as its cv file. A visitor sends the application token from step 2; a
logged-in user applies with their account's email and sends none
*/
export const applySchema = z.strictObject({
  name: nameSchema,
  phone: phoneSchema,
  applicationToken: z.string().min(1).max(2048).optional(),
})

export type ApplyPayload = z.output<typeof applySchema>

// The secret in a status link
export const statusTokenParamsSchema = z.strictObject({
  token: z.string().regex(/^[\w-]{20,128}$/, { error: "Not a status link" }),
})

export type StatusTokenParams = z.output<typeof statusTokenParamsSchema>

export const myApplicationsQuerySchema = z.strictObject({
  ...pagingShape(),
  status: z.enum(ApplicationStatus).optional(),
  // A job page shows the user's application for that posting
  jobPostingId: z.uuid().optional(),
})

export type MyApplicationsQuery = z.output<typeof myApplicationsQuerySchema>

// Reviewers see applications once the fee is paid
export const REVIEWABLE_STATUSES = ["SUBMITTED", "SHORTLISTED", "HIRED", "REJECTED"] as const

export const postingApplicationsQuerySchema = z.strictObject({
  ...pagingShape(),
  status: z.enum(REVIEWABLE_STATUSES).optional(),
})

export type PostingApplicationsQuery = z.output<typeof postingApplicationsQuerySchema>

export const updateApplicationStatusSchema = z.strictObject({
  status: z.enum(["SHORTLISTED", "REJECTED", "HIRED"]),
})

export type UpdateApplicationStatusPayload = z.output<typeof updateApplicationStatusSchema>
