import { z } from 'zod';
import { normalizeSize } from '../../common/sizes.js';
import { paginationQuerySchema } from '../../common/http/paginated.js';
import { priceSchema } from '../../common/money.js';
import { slugSchema } from '../../common/slug.js';

export const idParam = z.uuid();

/** "  xl " → "XL", "4y" → "4Y". */
export const sizeSchema = z.string().trim().min(1).max(10).transform(normalizeSize);

/** "  navy   blue " → "Navy Blue", so "black" and "Black" are the same color. */
export const colorSchema = z
  .string()
  .trim()
  .min(1)
  .max(30)
  .transform((value) =>
    value
      .split(/\s+/)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' '),
  );

const skuSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{1,63}$/, 'use letters, numbers and dashes');

const barcodeSchema = z
  .string()
  .trim()
  .regex(/^[0-9A-Za-z-]{4,64}$/, 'not a valid barcode');

export const createVariantSchema = z.strictObject({
  size: sizeSchema,
  color: colorSchema,
  /** Generated when missing, e.g. "SFDJ-BLA-32". */
  sku: skuSchema.optional(),
  /** Overrides the product's base price (e.g. 2XL costs more). */
  price: priceSchema.optional(),
  lowStockThreshold: z.number().int().min(0).max(10_000).optional(),
  barcode: barcodeSchema.optional(),
  /** Opening stock, recorded as a stock-in movement. Later changes go through inventory. */
  initialStock: z.number().int().min(0).max(100_000).default(0),
});
export type CreateVariant = z.infer<typeof createVariantSchema>;

export const updateVariantSchema = z
  .strictObject({
    size: sizeSchema.optional(),
    color: colorSchema.optional(),
    sku: skuSchema.optional(),
    /** null removes the override (back to the product's base price). */
    price: priceSchema.nullable().optional(),
    lowStockThreshold: z.number().int().min(0).max(10_000).optional(),
    barcode: barcodeSchema.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Send at least one field to change');
export type UpdateVariant = z.infer<typeof updateVariantSchema>;

export const createProductSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100),
    slug: slugSchema.optional(),
    description: z.string().trim().max(5000).optional(),
    categoryId: z.uuid(),
    basePrice: priceSchema,
    isActive: z.boolean().optional(),
    variants: z.array(createVariantSchema).max(200).default([]),
  })
  .refine(
    (value) =>
      new Set(value.variants.map((v) => `${v.size}|${v.color}`)).size === value.variants.length,
    { message: 'Each size + color combination can appear only once', path: ['variants'] },
  );
export type CreateProduct = z.infer<typeof createProductSchema>;

export const updateProductSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100),
    slug: slugSchema,
    description: z.string().trim().max(5000).nullable(),
    categoryId: z.uuid(),
    basePrice: priceSchema,
    isActive: z.boolean(),
    /** Shown large at the top of the home page. */
    isFeatured: z.boolean(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Send at least one field to change');
export type UpdateProduct = z.infer<typeof updateProductSchema>;

export const adminProductsQuerySchema = paginationQuerySchema.extend({
  /** Name, SKU or barcode contains this text. */
  search: z.string().trim().min(1).max(100).optional(),
  categoryId: z.uuid().optional(),
  isActive: z.stringbool().optional(),
  /** Only products with at least one active variant at or below its low-stock threshold. */
  lowStock: z.stringbool().optional(),
  /** Only products on sale right now. */
  onSale: z.stringbool().optional(),
});
export type AdminProductsQuery = z.infer<typeof adminProductsQuerySchema>;

export const storeProductsQuerySchema = paginationQuerySchema.extend({
  limit: z.coerce.number().int().min(1).max(48).default(24),
  search: z.string().trim().min(1).max(100).optional(),
  /** Category slug; a parent category includes its sub-categories. */
  category: slugSchema.optional(),
  size: sizeSchema.optional(),
  color: colorSchema.optional(),
  minPrice: priceSchema.optional(),
  maxPrice: priceSchema.optional(),
  inStock: z.stringbool().optional(),
  /** Only products on sale right now. */
  onSale: z.stringbool().optional(),
  /** discount: biggest percent off first. */
  sort: z.enum(['newest', 'price_asc', 'price_desc', 'name', 'discount']).default('newest'),
});
export type StoreProductsQuery = z.infer<typeof storeProductsQuerySchema>;

/** Which filters make sense for a category page or a search. */
export const storeFiltersQuerySchema = storeProductsQuerySchema.pick({
  category: true,
  search: true,
  onSale: true,
});
export type StoreFiltersQuery = z.infer<typeof storeFiltersQuerySchema>;

/**
 * A sale: percent off every size and colour. Without dates it starts now and runs until it is
 * ended (DELETE). With `endsAt` it ends by itself.
 */
export const saleSchema = z
  .strictObject({
    percent: z.number().int().min(1).max(90),
    startsAt: z.iso.datetime({ offset: true }).nullable().optional(),
    endsAt: z.iso.datetime({ offset: true }).nullable().optional(),
  })
  .refine((v) => !v.startsAt || !v.endsAt || new Date(v.endsAt) > new Date(v.startsAt), {
    message: 'The end must be after the start',
    path: ['endsAt'],
  })
  .refine((v) => !v.endsAt || new Date(v.endsAt) > new Date(), {
    message: 'The end is already in the past',
    path: ['endsAt'],
  });
export type Sale = z.infer<typeof saleSchema>;

export const bestSellersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(48).default(24),
});
export type BestSellersQuery = z.infer<typeof bestSellersQuerySchema>;
