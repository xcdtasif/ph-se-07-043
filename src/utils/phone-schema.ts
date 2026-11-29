import z from "zod"

// A Bangladeshi mobile number. Spaces, dashes and a +88 prefix are dropped, so it's stored as 01XXXXXXXXX
export const phoneSchema = z
  .string()
  .trim()
  .transform((phone) => phone.replace(/[\s-]/g, "").replace(/^\+?88(?=01)/, ""))
  .pipe(
    z.string().regex(/^01[3-9]\d{8}$/, {
      error: "Use a number like 01712345678",
    }),
  )
