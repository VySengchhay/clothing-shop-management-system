import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error.js';
import { Paginated } from '../../common/http/paginated.js';
import { money } from '../../common/money.js';
import { Prisma } from '../../generated/prisma/client.js';
import { StockMovementType } from '../../generated/prisma/enums.js';
import { CatalogCacheService } from '../../infra/cache/catalog-cache.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { Adjust, LowStockQuery, MovementsQuery, StockIn } from './inventory.schemas.js';
import { heldQuantities } from './stock-holds.js';

export interface MovementInput {
  variantId: string;
  /** +received / −sold / ± correction. Never 0. */
  delta: number;
  type: StockMovementType;
  reason?: string;
  orderId?: string;
  userId?: string | null;
}

export interface MovementResult {
  variantId: string;
  stockBefore: number;
  stockAfter: number;
}

const variantNotFound = (variantId: string) =>
  new AppError('VARIANT_NOT_FOUND', 'Product size/color not found.', HttpStatus.NOT_FOUND, {
    variantId,
  });

/**
 * The ONLY place stock changes. Every change is one atomic UPDATE plus one StockMovement row,
 * inside the caller's transaction, so stock_quantity always equals the sum of the movements.
 */
@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CatalogCacheService,
  ) {}

  /**
   * Applies one stock change inside a transaction.
   * The UPDATE only succeeds while the result stays ≥ 0 (rule 03: never sell more than we have),
   * and PostgreSQL row locking makes concurrent sales of the last item safe: exactly one wins.
   */
  async applyMovement(tx: Prisma.TransactionClient, input: MovementInput): Promise<MovementResult> {
    if (!Number.isInteger(input.delta) || input.delta === 0) {
      throw new Error(`Invalid stock delta ${input.delta}`);
    }

    const rows = await tx.$queryRaw<{ stock_quantity: number }[]>`
      UPDATE product_variants
         SET stock_quantity = stock_quantity + ${input.delta}, updated_at = now()
       WHERE id = ${input.variantId}::uuid
         AND stock_quantity + ${input.delta} >= 0
      RETURNING stock_quantity`;

    if (rows.length === 0) {
      const variant = await tx.productVariant.findUnique({
        where: { id: input.variantId },
        select: { sku: true, stockQuantity: true },
      });
      if (!variant) throw variantNotFound(input.variantId);
      // TC06: stock 3, request 5 → refused with the real number available.
      throw new AppError(
        'INSUFFICIENT_STOCK',
        `Only ${variant.stockQuantity} left in stock for ${variant.sku}.`,
        HttpStatus.CONFLICT,
        {
          variantId: input.variantId,
          sku: variant.sku,
          available: variant.stockQuantity,
          requested: -input.delta,
        },
      );
    }

    const stockAfter = rows[0]!.stock_quantity;
    await tx.stockMovement.create({
      data: {
        variantId: input.variantId,
        type: input.type,
        quantity: input.delta,
        stockAfter,
        reason: input.reason?.slice(0, 200),
        orderId: input.orderId,
        userId: input.userId ?? null,
      },
    });
    return { variantId: input.variantId, stockBefore: stockAfter - input.delta, stockAfter };
  }

  /**
   * Locks the variants' rows (in a fixed order, so concurrent sales never deadlock) and checks that
   * every line fits in what is AVAILABLE: stock minus units held by other customers' unpaid online
   * orders. Used by POS sales and online checkout. Throws INSUFFICIENT_STOCK for the first short line.
   * While the locks are held, nobody else can sell or hold these variants.
   */
  async lockAndCheckAvailable(
    tx: Prisma.TransactionClient,
    lines: { variantId: string; quantity: number }[],
    options: { excludeOrderId?: string } = {},
  ): Promise<Map<string, number>> {
    const ids = [...new Set(lines.map((line) => line.variantId))].sort();
    const rows = await tx.$queryRaw<{ id: string; sku: string; stock_quantity: number }[]>`
      SELECT id, sku, stock_quantity FROM product_variants
       WHERE id = ANY(${ids}::uuid[])
       ORDER BY id
         FOR UPDATE`;
    const held = await heldQuantities(tx, ids, options.excludeOrderId);

    const available = new Map<string, number>();
    for (const row of rows) {
      available.set(row.id, Math.max(0, row.stock_quantity - (held.get(row.id) ?? 0)));
    }
    for (const line of lines) {
      const row = rows.find((r) => r.id === line.variantId);
      if (!row) throw variantNotFound(line.variantId);
      const free = available.get(row.id)!;
      if (line.quantity > free) {
        // TC06 — also when the rest is held by customers who are paying right now.
        throw new AppError(
          'INSUFFICIENT_STOCK',
          free === 0 ? `${row.sku} is sold out.` : `Only ${free} left in stock for ${row.sku}.`,
          HttpStatus.CONFLICT,
          { variantId: row.id, sku: row.sku, available: free, requested: line.quantity },
        );
      }
    }
    return available;
  }

  /** Goods received. All lines succeed or none do. */
  async stockIn(actorId: string, input: StockIn): Promise<MovementResult[]> {
    const results = await this.prisma.$transaction(async (tx) => {
      await this.assertVariantsExist(
        tx,
        input.items.map((item) => item.variantId),
      );
      const out: MovementResult[] = [];
      // Fixed order (by id) so two big deliveries at once never deadlock.
      for (const item of [...input.items].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
        out.push(
          await this.applyMovement(tx, {
            variantId: item.variantId,
            delta: item.quantity,
            type: StockMovementType.IN,
            reason: input.note ? `Stock in: ${input.note}` : 'Stock in',
            userId: actorId,
          }),
        );
      }
      return out;
    });
    await this.cache.invalidate();
    return results;
  }

  /** Stocktake correction ("set") or a +/− change ("delta"), always with a reason. */
  async adjust(actorId: string, input: Adjust): Promise<MovementResult> {
    const result = await this.prisma.$transaction(async (tx) => {
      await this.assertVariantsExist(tx, [input.variantId]);

      let delta = input.quantity;
      if (input.mode === 'set') {
        // Lock the row so a sale cannot slip in between reading and writing.
        const [row] = await tx.$queryRaw<{ stock_quantity: number }[]>`
          SELECT stock_quantity FROM product_variants WHERE id = ${input.variantId}::uuid FOR UPDATE`;
        delta = input.quantity - row!.stock_quantity;
        if (delta === 0) {
          throw new AppError(
            'NO_CHANGE',
            `The stock is already ${input.quantity}.`,
            HttpStatus.CONFLICT,
          );
        }
      }

      return this.applyMovement(tx, {
        variantId: input.variantId,
        delta,
        type: StockMovementType.ADJUST,
        reason: [input.reason, input.note].filter(Boolean).join(': '),
        userId: actorId,
      });
    });
    await this.cache.invalidate();
    return result;
  }

  /** Stock history, newest first, with who did it and which order. */
  async movements(query: MovementsQuery) {
    const where: Prisma.StockMovementWhereInput = {
      variantId: query.variantId,
      type: query.type,
      ...(query.productId && { variant: { productId: query.productId } }),
      ...((query.from || query.to) && { createdAt: { gte: query.from, lte: query.to } }),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.stockMovement.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...Paginated.window(query),
        select: {
          id: true,
          type: true,
          quantity: true,
          stockAfter: true,
          reason: true,
          createdAt: true,
          variant: {
            select: {
              id: true,
              sku: true,
              size: true,
              color: true,
              product: { select: { id: true, name: true } },
            },
          },
          order: { select: { id: true, orderNo: true } },
          user: { select: { id: true, name: true } },
        },
      }),
      this.prisma.stockMovement.count({ where }),
    ]);

    const items = rows.map((row) => ({
      id: row.id,
      type: row.type,
      quantity: row.quantity,
      stockBefore: row.stockAfter - row.quantity,
      stockAfter: row.stockAfter,
      reason: row.reason,
      createdAt: row.createdAt.toISOString(),
      variant: {
        id: row.variant.id,
        sku: row.variant.sku,
        size: row.variant.size,
        color: row.variant.color,
      },
      product: row.variant.product,
      order: row.order,
      user: row.user,
    }));
    return new Paginated(items, total, query);
  }

  /** Sizes/colors to re-order: at or below their own threshold, emptiest first. */
  async lowStock(query: LowStockQuery) {
    const where: Prisma.ProductVariantWhereInput = {
      isActive: true,
      product: { deletedAt: null },
      stockQuantity: query.outOfStock
        ? 0
        : { lte: this.prisma.productVariant.fields.lowStockThreshold },
      ...(query.search && {
        OR: [
          { product: { name: { contains: query.search, mode: 'insensitive' } } },
          { sku: { contains: query.search, mode: 'insensitive' } },
        ],
      }),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.productVariant.findMany({
        where,
        orderBy: [{ stockQuantity: 'asc' }, { sku: 'asc' }],
        ...Paginated.window(query),
        select: {
          id: true,
          sku: true,
          size: true,
          color: true,
          stockQuantity: true,
          lowStockThreshold: true,
          product: { select: { id: true, name: true, isActive: true } },
        },
      }),
      this.prisma.productVariant.count({ where }),
    ]);
    return new Paginated(
      rows.map((row) => ({ ...row, outOfStock: row.stockQuantity === 0 })),
      total,
      query,
    );
  }

  /** Dashboard numbers for the inventory page. */
  async summary() {
    const [totals] = await this.prisma.$queryRaw<
      {
        variants: bigint;
        units: bigint;
        out_of_stock: bigint;
        low_stock: bigint;
        retail_value: Prisma.Decimal | null;
      }[]
    >`
      SELECT count(*)                                                        AS variants,
             coalesce(sum(v.stock_quantity), 0)                              AS units,
             count(*) FILTER (WHERE v.stock_quantity = 0)                    AS out_of_stock,
             count(*) FILTER (WHERE v.stock_quantity <= v.low_stock_threshold) AS low_stock,
             sum(v.stock_quantity * coalesce(v.price, p.base_price))         AS retail_value
        FROM product_variants v
        JOIN products p ON p.id = v.product_id
       WHERE v.is_active AND p.deleted_at IS NULL`;

    return {
      variants: Number(totals!.variants),
      units: Number(totals!.units),
      outOfStock: Number(totals!.out_of_stock),
      lowStock: Number(totals!.low_stock),
      /** Stock × selling price (there is no purchase cost in the system). */
      retailValue: money(new Prisma.Decimal(totals!.retail_value ?? 0)),
    };
  }

  private async assertVariantsExist(tx: Prisma.TransactionClient, ids: string[]): Promise<void> {
    const found = await tx.productVariant.findMany({
      where: { id: { in: ids }, product: { deletedAt: null } },
      select: { id: true },
    });
    const missing = ids.find((id) => !found.some((row) => row.id === id));
    if (missing) throw variantNotFound(missing);
  }
}
