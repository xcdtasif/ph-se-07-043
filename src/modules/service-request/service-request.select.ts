// What the requester sees: the area it's for and, for a customer's request, the connection it changes
export const serviceRequestSelect = {
  id: true,
  type: true,
  status: true,
  address: true,
  reason: true,
  meterNumber: true,
  fee: true,
  rejectReason: true,
  createdAt: true,
  updatedAt: true,
  area: {
    select: {
      id: true,
      name: true,
      feeder: {
        select: { id: true, name: true, code: true, zone: { select: { id: true, name: true } } },
      },
    },
  },
  customer: {
    select: {
      id: true,
      address: true,
      meterNumber: true,
      area: { select: { id: true, name: true } },
    },
  },
} as const

// What a Zone Manager or an admin sees: also who asked and who reviewed it
export const reviewServiceRequestSelect = {
  ...serviceRequestSelect,
  user: { select: { id: true, name: true, email: true, phone: true } },
  reviewedBy: { select: { id: true, name: true } },
} as const
