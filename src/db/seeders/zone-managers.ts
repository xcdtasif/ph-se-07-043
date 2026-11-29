import { seedUsers } from "../utils/seed-users.js"

const employee = (zoneCode: string) => ({ role: "ZONE_MANAGER" as const, zoneCode })

export const seedZoneManagers = () =>
  seedUsers(
    [
      {
        name: "Zone Manager 01",
        email: "zonemanager01@example.com",
        phone: "01711000022",
        employee: employee("MIR"),
        // At home in Dhanmondi, so they never review their own requests
        customer: {
          areaName: "Jigatola",
          address: "House 2, Jigatola Lane",
          meterNumber: "100000000022",
        },
      },
      { name: "Zone Manager 02", email: "zonemanager02@example.com", employee: employee("DHN") },
    ],
    "zone manager",
    "zone managers",
  )
