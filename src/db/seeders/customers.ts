import { seedUsers } from "../utils/seed-users.js"

/*
Customer 08 has no connection yet, like a new Google user, to try requesting one; Customer 09 has
asked for one, which Zone Manager 01 can approve
*/
export const seedCustomers = () =>
  seedUsers(
    [
      {
        name: "Customer 01",
        email: "customer01@example.com",
        phone: "01711000001",
        customer: {
          areaName: "Mirpur 10, Block C",
          address: "House 12, Road 4",
          meterNumber: "100000000001",
        },
      },
      {
        name: "Customer 02",
        email: "customer02@example.com",
        phone: "01711000002",
        customer: {
          areaName: "Mirpur 10, Block C",
          address: "House 7, Road 2",
          meterNumber: "100000000002",
        },
      },
      {
        name: "Customer 03",
        email: "customer03@example.com",
        phone: "01711000003",
        customer: {
          areaName: "Pallabi, Section 6",
          address: "House 21, Lane 3",
          meterNumber: "100000000003",
        },
      },
      {
        name: "Customer 04",
        email: "customer04@example.com",
        phone: "01711000004",
        customer: {
          areaName: "Dhanmondi Road 27",
          address: "House 5, Road 27",
          meterNumber: "100000000004",
        },
      },
      {
        name: "Customer 05",
        email: "customer05@example.com",
        phone: "01711000005",
        isBanned: true,
        customer: {
          areaName: "Jigatola",
          address: "House 9, Jigatola Lane",
          meterNumber: "100000000005",
        },
      },
      {
        name: "Customer 06",
        email: "customer06@example.com",
        phone: "01711000006",
        customer: {
          areaName: "Uttara Sector 10",
          address: "House 14, Road 11",
          meterNumber: "100000000006",
        },
      },
      {
        name: "Customer 07",
        email: "customer07@example.com",
        phone: "01711000007",
        customer: {
          areaName: "Mirpur 10, Block A",
          address: "House 3, Road 1",
          meterNumber: "100000000007",
        },
      },
      { name: "Customer 08", email: "customer08@example.com" },
      { name: "Customer 09", email: "customer09@example.com", phone: "01711000009" },
    ],
    "customer",
    "customers",
  )
