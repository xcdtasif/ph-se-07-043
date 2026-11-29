import httpStatus from "http-status"

import type { AuthUser } from "../modules/auth/auth.user.js"
import { AppError } from "./app-error.js"
import { managedZoneId } from "./managed-zone.js"

/*
The zone a list is limited to: an admin's optional zoneId (none means every zone), or the Zone
Manager's own zone, which another zoneId can't widen
*/
export const zoneScope = (user: AuthUser, zoneId?: string) => {
  if (user.employee?.role === "ADMIN") {
    return zoneId
  }

  const ownZoneId = managedZoneId(user)

  if (zoneId && zoneId !== ownZoneId) {
    throw new AppError(httpStatus.FORBIDDEN, "You can only see your own zone")
  }

  return ownZoneId
}
