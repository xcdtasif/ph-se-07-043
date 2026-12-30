import { Redis } from "@upstash/redis"

import { env } from "../config/env.js"

export const redis = new Redis({
  url: env.UPSTASH_REDIS_REST_URL,
  token: env.UPSTASH_REDIS_REST_TOKEN,
})

// The Redis database is shared with another API, so every key starts with this app's prefix
export const redisKey = (key: string) => `043:${key}`
