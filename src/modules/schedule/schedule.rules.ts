import type { ErrorItem } from "../../utils/app-error.js"
import { dhakaDate, dhakaDayRange } from "../../utils/dhaka-time.js"

const MINUTE_MS = 60 * 1000

const SLOT_MIN_MINUTES = 15
const SLOT_MAX_HOURS = 12
const SLOT_HORIZON_DAYS = 30
// The most Dhaka days one public read can cover: a week's forecast
export const SCHEDULE_MAX_DAYS = 7

/*
What's wrong with a slot's times, as validation errors. Used by the create schema and by the
update service, which only knows the full window after merging the change with the stored slot
*/
export const slotWindowIssues = (startsAt: Date, endsAt: Date, now = new Date()): ErrorItem[] => {
  const issues: ErrorItem[] = []
  const minutes = (endsAt.getTime() - startsAt.getTime()) / MINUTE_MS

  if (startsAt <= now) {
    issues.push({ path: "startsAt", message: "That start time has already passed" })
  } else if (startsAt.getTime() > now.getTime() + SLOT_HORIZON_DAYS * 24 * 60 * MINUTE_MS) {
    issues.push({ path: "startsAt", message: `Start within the next ${SLOT_HORIZON_DAYS} days` })
  }

  // A slot belongs to the Dhaka day it starts on: it ends by that day's midnight (or at it)
  if (endsAt > dhakaDayRange(dhakaDate(0, startsAt)).end) {
    issues.push({ path: "endsAt", message: "End by midnight on the day it starts" })
  } else if (minutes < SLOT_MIN_MINUTES || minutes > SLOT_MAX_HOURS * 60) {
    issues.push({
      path: "endsAt",
      message: `A slot lasts ${SLOT_MIN_MINUTES} minutes to ${SLOT_MAX_HOURS} hours`,
    })
  }

  return issues
}
