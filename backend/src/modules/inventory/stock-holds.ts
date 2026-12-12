import { Prisma } from '../../generated/prisma/client.js';

type Db = Pick<Prisma.TransactionClient, '$queryRaw'>;

/**
 * Units held by online orders that are waiting for payment.
 *
 * A hold is not a separate record: it IS the unpaid order (status PENDING_PAYMENT) until its
 * expiresAt. So holds can never drift from the orders, and they end by themselves when time is up,
 * even if a server crashed. Real stock only goes down when the order is paid (rule 05).
 *
 *   available to sell = stock_quantity − held
 */
export async function heldQuantities(
  db: Db,
  variantIds: string[],
  excludeOrderId?: string,
): Promise<Map<string, number>> {
  if (variantIds.length === 0) return new Map();
  const rows = await db.$queryRaw<{ variant_id: string; held: bigint }[]>`
    SELECT oi.variant_id, sum(oi.quantity) AS held
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
     WHERE o.status = 'PENDING_PAYMENT'
       AND o.expires_at > now()
       AND oi.variant_id = ANY(${variantIds}::uuid[])
       ${excludeOrderId ? Prisma.sql`AND o.id <> ${excludeOrderId}::uuid` : Prisma.empty}
     GROUP BY oi.variant_id`;
  return new Map(rows.map((row) => [row.variant_id, Number(row.held)]));
}
