import { Prisma } from '../../generated/prisma/client.js';

/** The sale fields of a product (percent off every size and colour, optionally between two dates). */
export interface ProductSale {
  discountPercent: number | null;
  discountStartsAt: Date | null;
  discountEndsAt: Date | null;
}

export const SALE_SELECT = {
  discountPercent: true,
  discountStartsAt: true,
  discountEndsAt: true,
} as const satisfies Prisma.ProductSelect;

/** Percent off right now (0 = no sale): set, already started, not yet ended. */
export function activePercent(sale: ProductSale, now: Date = new Date()): number {
  const percent = sale.discountPercent ?? 0;
  if (percent <= 0) return 0;
  if (sale.discountStartsAt && sale.discountStartsAt > now) return 0;
  if (sale.discountEndsAt && sale.discountEndsAt <= now) return 0;
  return percent;
}

const CENT = new Prisma.Decimal('0.01');

/**
 * The price after `percent` off, rounded to the cent (half up), never below $0.01:
 * $25.00 − 20% = $20.00; $0.05 − 30% = $0.04 (0.035 rounds up); $0.01 − 50% = $0.01.
 */
export function salePrice(listPrice: Prisma.Decimal, percent: number): Prisma.Decimal {
  if (percent <= 0) return listPrice;
  const price = listPrice
    .times(100 - percent)
    .dividedBy(100)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  return Prisma.Decimal.max(price, CENT);
}

/** What one item costs now, and what it costs without the sale. */
export function priceOf(
  variantPrice: Prisma.Decimal | null,
  product: { basePrice: Prisma.Decimal } & ProductSale,
  now: Date = new Date(),
): { price: Prisma.Decimal; listPrice: Prisma.Decimal; percent: number } {
  const listPrice = variantPrice ?? product.basePrice;
  const price = salePrice(listPrice, activePercent(product, now));
  // A sale that does not lower this price (e.g. $0.01) is not shown as a discount.
  return { price, listPrice, percent: price.lt(listPrice) ? activePercent(product, now) : 0 };
}

/** Prisma filter: products on sale right now. */
export function onSaleWhere(now: Date = new Date()): Prisma.ProductWhereInput {
  return {
    discountPercent: { gt: 0 },
    AND: [
      { OR: [{ discountStartsAt: null }, { discountStartsAt: { lte: now } }] },
      { OR: [{ discountEndsAt: null }, { discountEndsAt: { gt: now } }] },
    ],
  };
}
