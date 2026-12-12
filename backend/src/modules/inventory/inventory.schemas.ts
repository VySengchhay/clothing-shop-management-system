import { z } from 'zod';
import { paginationQuerySchema } from '../../common/http/paginated.js';
import { StockMovementType } from '../../generated/prisma/enums.js';

const quantity = z.number().int().min(1).max(100_000);

/** Goods received (from a supplier, a transfer…). One request can cover many sizes/colors. */
export const stockInSchema = z
  .strictObject({
    items: z
      .array(z.strictObject({ variantId: z.uuid(), quantity }))
      .min(1)
      .max(200),
    /** e.g. supplier invoice number "INV-2026-0042" */
    note: z.string().trim().max(150).optional(),
  })
  .refine(
    (value) => new Set(value.items.map((item) => item.variantId)).size === value.items.length,
    { message: 'List each variant once', path: ['items'] },
  );
export type StockIn = z.infer<typeof stockInSchema>;

export const ADJUST_REASONS = [
  'COUNT',
  'DAMAGED',
  'LOST',
  'RETURNED_TO_SUPPLIER',
  'FOUND',
  'OTHER',
] as const;

/**
 * Corrections:
 *  - mode "set":   the shelf count after a stocktake ("we really have 7")
 *  - mode "delta": add or remove a number (−2 damaged, +1 found)
 */
export const adjustSchema = z
  .discriminatedUnion('mode', [
    z.strictObject({
      mode: z.literal('set'),
      variantId: z.uuid(),
      quantity: z.number().int().min(0).max(1_000_000),
      reason: z.enum(ADJUST_REASONS),
      note: z.string().trim().max(150).optional(),
    }),
    z.strictObject({
      mode: z.literal('delta'),
      variantId: z.uuid(),
      quantity: z
        .number()
        .int()
        .min(-100_000)
        .max(100_000)
        .refine((value) => value !== 0, 'cannot be 0'),
      reason: z.enum(ADJUST_REASONS),
      note: z.string().trim().max(150).optional(),
    }),
  ])
  .refine((value) => value.reason !== 'OTHER' || Boolean(value.note), {
    message: 'Explain the change in "note" when the reason is OTHER',
    path: ['note'],
  });
export type Adjust = z.infer<typeof adjustSchema>;

/** "2026-12-01" or "2026-12-01T09:30:00+07:00" (a string, so Swagger can describe it). */
const dateParam = z
  .union([z.iso.date(), z.iso.datetime({ offset: true })])
  .transform((value) => new Date(value));

export const movementsQuerySchema = paginationQuerySchema.extend({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  variantId: z.uuid().optional(),
  productId: z.uuid().optional(),
  type: z.enum(StockMovementType).optional(),
  from: dateParam.optional(),
  to: dateParam.optional(),
});
export type MovementsQuery = z.infer<typeof movementsQuerySchema>;

export const lowStockQuerySchema = paginationQuerySchema.extend({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  /** Only variants with nothing left. */
  outOfStock: z.stringbool().optional(),
});
export type LowStockQuery = z.infer<typeof lowStockQuerySchema>;
