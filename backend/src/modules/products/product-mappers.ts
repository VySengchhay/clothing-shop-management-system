import { money, toMoney } from '../../common/money.js';
import type { Prisma } from '../../generated/prisma/client.js';

const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '3XL', '4XL', '5XL'];

/** XS < S < M < L < XL…, then numbers (28 < 30 < 32), then anything else alphabetically. */
export function compareSizes(a: string, b: string): number {
  const ia = SIZE_ORDER.indexOf(a);
  const ib = SIZE_ORDER.indexOf(b);
  if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  const na = Number.parseFloat(a);
  const nb = Number.parseFloat(b);
  if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
  return a.localeCompare(b, 'en', { numeric: true });
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

// ─── Store (public) ─────────────────────────────────────────

export const STORE_CARD_SELECT = {
  id: true,
  name: true,
  slug: true,
  basePrice: true,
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
  /** Lowest and highest price over the active variants (equal when one price). */
  priceFrom: string;
  priceTo: string;
  sizes: string[];
  colors: string[];
  inStock: boolean;
  image: ImageRef | null;
}

export function toStoreCard(
  row: StoreCardRow,
  imageUrl: (key: string) => string | null,
  held: Map<string, number> = new Map(),
): StoreProductCard {
  const prices = row.variants.map((v) => v.price ?? row.basePrice);
  const sorted = prices.length ? prices.sort((a, b) => a.comparedTo(b)) : [row.basePrice];
  const image = row.images[0];
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    category: row.category,
    priceFrom: money(sorted[0]!),
    priceTo: money(sorted[sorted.length - 1]!),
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
      price: money(v.price ?? row.basePrice),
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
    .map((v) => toAdminVariant(v, row.basePrice))
    .sort((a, b) => a.color.localeCompare(b.color) || compareSizes(a.size, b.size));
  const active = variants.filter((v) => v.isActive);
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    basePrice: money(row.basePrice),
    isActive: row.isActive,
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
