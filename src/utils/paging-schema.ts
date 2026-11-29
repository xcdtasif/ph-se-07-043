import z from "zod"

// A list query's page and page size, spread into its schema: 10 a page unless the list says
export const pagingShape = ({ fallback = 10, max = 50 } = {}) => ({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(max).default(fallback),
})
