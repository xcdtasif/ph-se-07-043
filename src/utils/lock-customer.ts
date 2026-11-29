import { Prisma } from "../generated/prisma/client.js"

/*
Locks an active customer row and says whether it's still active. Disconnecting takes UPDATE; an
approval or a paid request that changes the connection takes SHARE, so a connection can't end
while a move or meter change is being approved or applied
*/
export const lockActiveCustomer = async (
  tx: Prisma.TransactionClient,
  id: string,
  mode: "SHARE" | "UPDATE",
) => {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM customers
    WHERE id = ${id} AND ended_at IS NULL
    FOR ${Prisma.raw(mode)}`

  return rows.length > 0
}
