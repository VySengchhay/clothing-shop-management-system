import { HttpStatus } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { priceOf, SALE_SELECT } from '../products/pricing.js';

export interface RequestedLine {
  variantId: string;
  quantity: number;
}

export interface PricedLine {
  variantId: string;
  productName: string;
  sku: string;
  size: string;
  color: string;
  quantity: number;
  unitPrice: Prisma.Decimal;
  /** The price before the sale, when sold at a discount; null otherwise. */
  listPrice: Prisma.Decimal | null;
  lineTotal: Prisma.Decimal;
}

/** The same size/color scanned twice becomes one line with the quantities added. */
export function mergeLines(lines: RequestedLine[]): RequestedLine[] {
  const merged = new Map<string, number>();
  for (const line of lines) {
    merged.set(line.variantId, (merged.get(line.variantId) ?? 0) + line.quantity);
  }
  return [...merged.entries()].map(([variantId, quantity]) => ({ variantId, quantity }));
}

/**
 * Looks up the current price (after any sale) of every line ON THE SERVER (the client never sends prices) and
 * copies the product details into the line, so receipts never change later (rule 04).
 * Variants must be on sale: active, in an active, not-deleted product.
 */
export async function priceLines(
  tx: Prisma.TransactionClient,
  lines: RequestedLine[],
): Promise<PricedLine[]> {
  const variants = await tx.productVariant.findMany({
    where: { id: { in: lines.map((line) => line.variantId) } },
    select: {
      id: true,
      sku: true,
      size: true,
      color: true,
      price: true,
      isActive: true,
      product: {
        select: { name: true, basePrice: true, isActive: true, deletedAt: true, ...SALE_SELECT },
      },
    },
  });
  const byId = new Map(variants.map((variant) => [variant.id, variant]));

  return lines.map((line) => {
    const variant = byId.get(line.variantId);
    if (!variant || !variant.isActive || !variant.product.isActive || variant.product.deletedAt) {
      throw new AppError(
        'ITEM_NOT_AVAILABLE',
        variant ? `${variant.product.name} (${variant.sku}) is not for sale.` : 'Item not found.',
        HttpStatus.CONFLICT,
        { variantId: line.variantId },
      );
    }
    // The sale price when the product is on sale right now (rule 04: kept on the line).
    const { price: unitPrice, listPrice, percent } = priceOf(variant.price, variant.product);
    return {
      variantId: variant.id,
      productName: variant.product.name,
      sku: variant.sku,
      size: variant.size,
      color: variant.color,
      quantity: line.quantity,
      unitPrice,
      listPrice: percent ? listPrice : null,
      lineTotal: unitPrice.times(line.quantity),
    };
  });
}
