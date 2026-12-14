import { money, toMoney } from '../../common/money.js';
import { compareSizes } from '../../common/sizes.js';

export { compareSizes };
import type { Prisma } from '../../generated/prisma/client.js';
import { activePercent, priceOf, salePrice, SALE_SELECT, type ProductSale } from './pricing.js';

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

// ─── Store (public) ─────────────────────────────────────────

export const STORE_CARD_SELECT = {
  id: true,
  name: true,
  slug: true,
  basePrice: true,
  ...SALE_SELECT,
  createdAt: true,
  category: { select: { name: true, slug: true } },
  variants: {
    where: { isActive: true },
    select: { id: true, size: true, color: true, price: true, stockQuantity: true },
  },
  images: {
    orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
    take: 1,
    select: { keyThumb: true, alt: true },
  },
} as const satisfies Prisma.ProductSelect;

type StoreCardRow = Prisma.ProductGetPayload<{ select: typeof STORE_CARD_SELECT }>;

export interface ImageRef {
  /** Filled in by the images step (S3). */
  url: string | null;
  alt: string | null;
}

export interface StoreProductCard {
  id: string;
  name: string;
  slug: string;
  category: { name: string; slug: string };
  /** Lowest and highest price over the active variants (equal when one price), after any sale. */
  priceFrom: string;
  priceTo: string;
  /** On sale: the same range before the sale, the percent off, and when it ends (null = no end). */
  sale: SaleInfo | null;
  sizes: string[];
  colors: string[];
  inStock: boolean;
  image: ImageRef | null;
}

export interface SaleInfo {
  percent: number;
  listFrom: string;
  listTo: string;
  endsAt: string | null;
}

/** Sale details for a response, or null when the product is not on sale now. */
function saleInfo(product: ProductSale, listPrices: Prisma.Decimal[]): SaleInfo | null {
  const percent = activePercent(product);
  if (!percent || !listPrices.length) return null;
  // Only when at least one price really goes down (not 30% off $0.01).
  if (!listPrices.some((p) => salePrice(p, percent).lt(p))) return null;
  const sorted = [...listPrices].sort((a, b) => a.comparedTo(b));
  return {
    percent,
    listFrom: money(sorted[0]!),
    listTo: money(sorted[sorted.length - 1]!),
    endsAt: product.discountEndsAt?.toISOString() ?? null,
  };
}

export function toStoreCard(
  row: StoreCardRow,
  imageUrl: (key: string) => string | null,
  held: Map<string, number> = new Map(),
): StoreProductCard {
  const listPrices = row.variants.length
    ? row.variants.map((v) => v.price ?? row.basePrice)
    : [row.basePrice];
  const percent = activePercent(row);
  const sorted = listPrices.map((p) => salePrice(p, percent)).sort((a, b) => a.comparedTo(b));
  const image = row.images[0];
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    category: row.category,
    priceFrom: money(sorted[0]!),
    priceTo: money(sorted[sorted.length - 1]!),
    sale: saleInfo(row, listPrices),
    sizes: unique(row.variants.map((v) => v.size)).sort(compareSizes),
    colors: unique(row.variants.map((v) => v.color)),
    inStock: row.variants.some((v) => v.stockQuantity - (held.get(v.id) ?? 0) > 0),
    image: image ? { url: imageUrl(image.keyThumb), alt: image.alt } : null,
  };
}

export const STORE_DETAIL_SELECT = {
  id: true,
  name: true,
  slug: true,
  description: true,
  basePrice: true,
  ...SALE_SELECT,
  category: {
    select: { name: true, slug: true, parent: { select: { name: true, slug: true } } },
  },
  variants: {
    where: { isActive: true },
    select: { id: true, sku: true, size: true, color: true, price: true, stockQuantity: true },
  },
  images: {
    orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
    select: { id: true, keyThumb: true, keyLarge: true, alt: true },
  },
} as const satisfies Prisma.ProductSelect;

type StoreDetailRow = Prisma.ProductGetPayload<{ select: typeof STORE_DETAIL_SELECT }>;

/** `price` after any sale; `listPrice` before it (only when on sale). */
function variantPrices(
  variantPrice: Prisma.Decimal | null,
  product: { basePrice: Prisma.Decimal } & ProductSale,
): { price: string; listPrice: string | null } {
  const { price, listPrice, percent } = priceOf(variantPrice, product);
  return { price: money(price), listPrice: percent ? money(listPrice) : null };
}

/** How many units the store page says are left (never the exact warehouse count above this). */
const SHOWN_STOCK_CAP = 10;

export function toStoreDetail(
  row: StoreDetailRow,
  imageUrl: (key: string) => string | null,
  held: Map<string, number> = new Map(),
) {
  const variants = row.variants
    .map((v) => ({
      id: v.id,
      sku: v.sku,
      size: v.size,
      color: v.color,
      ...variantPrices(v.price, row),
      inStock: v.stockQuantity - (held.get(v.id) ?? 0) > 0,
      /** Exact when 10 or fewer ("Only 3 left"), otherwise 10. */
      available: Math.max(0, Math.min(v.stockQuantity - (held.get(v.id) ?? 0), SHOWN_STOCK_CAP)),
    }))
    .sort((a, b) => a.color.localeCompare(b.color) || compareSizes(a.size, b.size));

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    category: row.category,
    basePrice: money(row.basePrice),
    sale: saleInfo(
      row,
      row.variants.map((v) => v.price ?? row.basePrice),
    ),
    sizes: unique(variants.map((v) => v.size)).sort(compareSizes),
    colors: unique(variants.map((v) => v.color)),
    inStock: variants.some((v) => v.inStock),
    variants,
    images: row.images.map((image) => ({
      id: image.id,
      thumbUrl: imageUrl(image.keyThumb),
      url: imageUrl(image.keyLarge),
      alt: image.alt,
    })),
  };
}

export type StoreProductDetail = ReturnType<typeof toStoreDetail>;

// ─── Admin ──────────────────────────────────────────────────

export const ADMIN_VARIANT_SELECT = {
  id: true,
  sku: true,
  size: true,
  color: true,
  price: true,
  stockQuantity: true,
  lowStockThreshold: true,
  barcode: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.ProductVariantSelect;

type AdminVariantRow = Prisma.ProductVariantGetPayload<{ select: typeof ADMIN_VARIANT_SELECT }>;

export function toAdminVariant(v: AdminVariantRow, basePrice: Prisma.Decimal) {
  return {
    id: v.id,
    sku: v.sku,
    size: v.size,
    color: v.color,
    /** The variant's own price, or null when it uses the product's base price. */
    priceOverride: toMoney(v.price),
    price: money(v.price ?? basePrice),
    stockQuantity: v.stockQuantity,
    lowStockThreshold: v.lowStockThreshold,
    isLowStock: v.isActive && v.stockQuantity <= v.lowStockThreshold,
    barcode: v.barcode,
    isActive: v.isActive,
    createdAt: v.createdAt.toISOString(),
    updatedAt: v.updatedAt.toISOString(),
  };
}

export type AdminVariant = ReturnType<typeof toAdminVariant>;

export const ADMIN_PRODUCT_SELECT = {
  id: true,
  name: true,
  slug: true,
  description: true,
  basePrice: true,
  isActive: true,
  isFeatured: true,
  ...SALE_SELECT,
  createdAt: true,
  updatedAt: true,
  category: { select: { id: true, name: true, slug: true } },
  variants: { select: ADMIN_VARIANT_SELECT },
  images: {
    orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
    select: {
      id: true,
      keyThumb: true,
      keyLarge: true,
      alt: true,
      isPrimary: true,
      sortOrder: true,
    },
  },
} as const satisfies Prisma.ProductSelect;

type AdminProductRow = Prisma.ProductGetPayload<{ select: typeof ADMIN_PRODUCT_SELECT }>;

export function toAdminProduct(row: AdminProductRow, imageUrl: (key: string) => string | null) {
  const variants = row.variants
    .map((v) => {
      const now = priceOf(v.price, row);
      return {
        ...toAdminVariant(v, row.basePrice),
        /** What the counter charges now when on sale; null when not on sale. */
        salePrice: now.percent ? money(now.price) : null,
      };
    })
    .sort((a, b) => a.color.localeCompare(b.color) || compareSizes(a.size, b.size));
  const active = variants.filter((v) => v.isActive);
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    basePrice: money(row.basePrice),
    isActive: row.isActive,
    isFeatured: row.isFeatured,
    /** The sale as set (it may not have started, or may have ended). */
    discount: row.discountPercent
      ? {
          percent: row.discountPercent,
          startsAt: row.discountStartsAt?.toISOString() ?? null,
          endsAt: row.discountEndsAt?.toISOString() ?? null,
          /** On sale right now. */
          active: activePercent(row) > 0,
        }
      : null,
    category: row.category,
    totalStock: active.reduce((sum, v) => sum + v.stockQuantity, 0),
    lowStockCount: active.filter((v) => v.isLowStock).length,
    variants,
    images: row.images.map((image) => ({
      id: image.id,
      thumbUrl: imageUrl(image.keyThumb),
      url: imageUrl(image.keyLarge),
      alt: image.alt,
      isPrimary: image.isPrimary,
      sortOrder: image.sortOrder,
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type AdminProduct = ReturnType<typeof toAdminProduct>;
