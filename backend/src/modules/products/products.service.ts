import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { AppError } from '../../common/errors/app-error.js';
import { Paginated } from '../../common/http/paginated.js';
import { money, toDecimal } from '../../common/money.js';
import { compareSizes } from '../../common/sizes.js';
import { slugify, uniqueSlug } from '../../common/slug.js';
import { Prisma } from '../../generated/prisma/client.js';
import { StockMovementType } from '../../generated/prisma/enums.js';
import type { Env } from '../../config/env.schema.js';
import { CatalogCacheService } from '../../infra/cache/catalog-cache.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { heldQuantities } from '../inventory/stock-holds.js';
import {
  ADMIN_PRODUCT_SELECT,
  STORE_CARD_SELECT,
  STORE_DETAIL_SELECT,
  toAdminProduct,
  toStoreCard,
  toStoreDetail,
  type AdminProduct,
  type StoreProductCard,
  type StoreProductDetail,
} from './product-mappers.js';
import type {
  AdminProductsQuery,
  BestSellersQuery,
  CreateProduct,
  CreateVariant,
  StoreFiltersQuery,
  StoreProductsQuery,
  Sale,
  UpdateProduct,
} from './products.schemas.js';
import { ProductImageUrls } from './product-image-urls.js';
import { onSaleWhere } from './pricing.js';

export const productNotFound = () =>
  new AppError('PRODUCT_NOT_FOUND', 'Product not found.', HttpStatus.NOT_FOUND);

export interface StoreHome {
  featured: StoreProductCard | null;
  newArrivals: StoreProductCard[];
  onSale: StoreProductCard[];
  sale: { products: number; upToPercent: number; endsAt: string | null } | null;
  bestSellers: StoreProductCard[];
  categories: {
    id: string;
    name: string;
    slug: string;
    productCount: number;
    image: { url: string | null; alt: string | null } | null;
  }[];
  /** Where and when to collect orders. */
  shop: { name: string; address: string | null; phone: string | null; hours: string | null };
}

export interface StoreFilters {
  sizes: string[];
  colors: string[];
  price: { min: string | null; max: string | null };
}

/** Newest first, but taking turns between categories, so a section is not all one kind. */
function takeTurns(cards: StoreProductCard[], count: number): StoreProductCard[] {
  const groups = new Map<string, StoreProductCard[]>();
  for (const card of cards) {
    const list = groups.get(card.category.slug) ?? [];
    list.push(card);
    groups.set(card.category.slug, list);
  }
  const lists = [...groups.values()];
  const out: StoreProductCard[] = [];
  for (let i = 0; out.length < count && lists.some((l) => l[i]); i++) {
    for (const list of lists) if (list[i] && out.length < count) out.push(list[i]!);
  }
  return out;
}

/** Products the store shows: active, not deleted, in an active category. */
const VISIBLE: Prisma.ProductWhereInput = {
  isActive: true,
  deletedAt: null,
  category: { isActive: true },
};

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CatalogCacheService,
    private readonly audit: AuditService,
    private readonly images: ProductImageUrls,
    private readonly config: ConfigService<Env, true>,
  ) {}

  // ─── Store ────────────────────────────────────────────────

  /** Search and filter (TC07). Cached per query. */
  storeList(query: StoreProductsQuery): Promise<{ items: StoreProductCard[]; total: number }> {
    return this.cache.getOrSet('products:list', query, async () => {
      const where = await this.storeWhere(query);
      const orderBy: Prisma.ProductOrderByWithRelationInput[] =
        query.sort === 'price_asc'
          ? [{ basePrice: 'asc' }, { name: 'asc' }]
          : query.sort === 'price_desc'
            ? [{ basePrice: 'desc' }, { name: 'asc' }]
            : query.sort === 'name'
              ? [{ name: 'asc' }]
              : query.sort === 'discount'
                ? [{ discountPercent: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }]
                : [{ createdAt: 'desc' }];

      const [rows, total] = await this.prisma.$transaction([
        this.prisma.product.findMany({
          where,
          select: STORE_CARD_SELECT,
          orderBy,
          ...Paginated.window(query),
        }),
        this.prisma.product.count({ where }),
      ]);
      const held = await heldQuantities(
        this.prisma,
        rows.flatMap((row) => row.variants.map((v) => v.id)),
      );
      return { items: rows.map((row) => toStoreCard(row, this.images.url, held)), total };
    });
  }

  storeDetail(slug: string): Promise<StoreProductDetail> {
    return this.cache.getOrSet('products:detail', slug, async () => {
      const row = await this.prisma.product.findFirst({
        where: { ...VISIBLE, slug },
        select: STORE_DETAIL_SELECT,
      });
      if (!row) throw productNotFound();
      const held = await heldQuantities(
        this.prisma,
        row.variants.map((v) => v.id),
      );
      return toStoreDetail(row, this.images.url, held);
    });
  }

  /** Most pieces sold (paid orders) in the last 30 days, best first. Cached like the catalog. */
  storeBestSellers(query: BestSellersQuery): Promise<StoreProductCard[]> {
    return this.cache.getOrSet('products:best', query, async () => {
      const ranked = await this.prisma.$queryRaw<{ product_id: string }[]>`
        SELECT v.product_id
          FROM order_items i
          JOIN orders o ON o.id = i.order_id
          JOIN product_variants v ON v.id = i.variant_id
         WHERE o.status IN ('PAID', 'READY_FOR_PICKUP', 'PICKED_UP')
           AND o.paid_at >= now() - interval '30 days'
         GROUP BY v.product_id
         ORDER BY sum(i.quantity) DESC, max(o.paid_at) DESC
         LIMIT ${query.limit * 2}`;
      return this.cardsInOrder(
        ranked.map((r) => r.product_id),
        query.limit,
      );
    });
  }

  /**
   * Everything the home page shows, in one cached answer: the featured product, new arrivals,
   * the sale, best sellers and the main categories with a photo each.
   */
  storeHome(): Promise<StoreHome> {
    return this.cache.getOrSet('home', {}, async () => {
      const [featuredRows, newArrivals, onSale, bestSellers, saleTotals] = await Promise.all([
        this.prisma.product.findMany({
          where: { ...VISIBLE, isFeatured: true, images: { some: {} } },
          select: { id: true },
          orderBy: { updatedAt: 'desc' },
          take: 1,
        }),
        this.storeList({ sort: 'newest', page: 1, limit: 40 }),
        this.storeList({ sort: 'discount', onSale: true, page: 1, limit: 8 }),
        this.storeBestSellers({ limit: 8 }),
        this.prisma.product.aggregate({
          where: { ...VISIBLE, ...onSaleWhere() },
          _count: true,
          _max: { discountPercent: true },
          _min: { discountEndsAt: true },
        }),
      ]);
      const [featured] = featuredRows.length
        ? await this.cardsInOrder(
            featuredRows.map((r) => r.id),
            1,
          )
        : [newArrivals.items.find((p) => p.image) ?? newArrivals.items[0] ?? null];

      return {
        featured: featured ?? null,
        newArrivals: takeTurns(
          newArrivals.items.filter((p) => p.id !== featured?.id),
          8,
        ),
        onSale: onSale.items,
        sale: saleTotals._count
          ? {
              products: saleTotals._count,
              upToPercent: saleTotals._max.discountPercent ?? 0,
              /** The soonest end among products on sale (null when none has an end). */
              endsAt: saleTotals._min.discountEndsAt?.toISOString() ?? null,
            }
          : null,
        bestSellers,
        categories: await this.homeCategories(),
        shop: {
          name: this.config.get('SHOP_NAME', { infer: true }),
          address: this.config.get('SHOP_ADDRESS', { infer: true }) ?? null,
          phone: this.config.get('SHOP_PHONE', { infer: true }) ?? null,
          hours: this.config.get('SHOP_HOURS', { infer: true }) ?? null,
        },
      };
    });
  }

  /** Top-level categories that have products, each with its newest product photo. */
  private async homeCategories(): Promise<StoreHome['categories']> {
    const categories = await this.prisma.category.findMany({
      where: { parentId: null, isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, slug: true, children: { select: { id: true } } },
    });
    const out: StoreHome['categories'] = [];
    for (const category of categories) {
      const ids = [category.id, ...category.children.map((c) => c.id)];
      const where = { ...VISIBLE, categoryId: { in: ids } };
      const [count, withPhoto] = await Promise.all([
        this.prisma.product.count({ where }),
        this.prisma.product.findFirst({
          where: { ...where, images: { some: {} } },
          orderBy: { createdAt: 'desc' },
          select: {
            images: {
              orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
              take: 1,
              select: { keyLarge: true, alt: true },
            },
          },
        }),
      ]);
      if (!count) continue;
      const image = withPhoto?.images[0];
      out.push({
        id: category.id,
        name: category.name,
        slug: category.slug,
        productCount: count,
        image: image ? { url: this.images.url(image.keyLarge), alt: image.alt } : null,
      });
    }
    return out;
  }

  /** Store cards for these product ids, in this order, visible ones only. */
  private async cardsInOrder(ids: string[], limit: number): Promise<StoreProductCard[]> {
    if (!ids.length) return [];
    const rows = await this.prisma.product.findMany({
      where: { ...VISIBLE, id: { in: ids } },
      select: STORE_CARD_SELECT,
    });
    const held = await heldQuantities(
      this.prisma,
      rows.flatMap((row) => row.variants.map((v) => v.id)),
    );
    const byId = new Map(rows.map((row) => [row.id, toStoreCard(row, this.images.url, held)]));
    return ids
      .map((id) => byId.get(id))
      .filter((card): card is StoreProductCard => Boolean(card))
      .slice(0, limit);
  }

  /** Sizes, colours and the price range of what a category page or a search shows. */
  storeFilters(query: StoreFiltersQuery): Promise<StoreFilters> {
    return this.cache.getOrSet('products:filters', query, async () => {
      const where = await this.storeWhere(query);
      const variants = await this.prisma.productVariant.findMany({
        where: { isActive: true, product: where },
        select: { size: true, color: true, price: true, product: { select: { basePrice: true } } },
      });
      const prices = variants.map((v) => v.price ?? v.product.basePrice);
      const min = prices.reduce<Prisma.Decimal | null>(
        (m, p) => (m === null || p.lt(m) ? p : m),
        null,
      );
      const max = prices.reduce<Prisma.Decimal | null>(
        (m, p) => (m === null || p.gt(m) ? p : m),
        null,
      );
      return {
        sizes: [...new Set(variants.map((v) => v.size))].sort(compareSizes),
        colors: [...new Set(variants.map((v) => v.color))].sort((a, b) => a.localeCompare(b)),
        price: { min: min ? money(min) : null, max: max ? money(max) : null },
      };
    });
  }

  private async storeWhere(
    query: Pick<StoreProductsQuery, 'category' | 'search'> & Partial<StoreProductsQuery>,
  ): Promise<Prisma.ProductWhereInput> {
    const and: Prisma.ProductWhereInput[] = [VISIBLE];

    if (query.category) {
      const category = await this.prisma.category.findFirst({
        where: { slug: query.category, isActive: true },
        select: { id: true, children: { where: { isActive: true }, select: { id: true } } },
      });
      // Unknown category: no results rather than every product.
      const ids = category ? [category.id, ...category.children.map((c) => c.id)] : [];
      and.push({ categoryId: { in: ids } });
    }

    if (query.search) {
      and.push({
        OR: [
          { name: { contains: query.search, mode: 'insensitive' } },
          { description: { contains: query.search, mode: 'insensitive' } },
          { category: { name: { contains: query.search, mode: 'insensitive' } } },
          {
            variants: {
              some: { isActive: true, sku: { contains: query.search, mode: 'insensitive' } },
            },
          },
        ],
      });
    }

    const variant: Prisma.ProductVariantWhereInput = { isActive: true };
    if (query.size) variant.size = { equals: query.size, mode: 'insensitive' };
    if (query.color) variant.color = { equals: query.color, mode: 'insensitive' };
    if (query.inStock) variant.stockQuantity = { gt: 0 };
    if (query.size || query.color || query.inStock) and.push({ variants: { some: variant } });
    if (query.onSale) and.push(onSaleWhere());

    if (query.minPrice || query.maxPrice) {
      const range: Prisma.DecimalFilter = {};
      if (query.minPrice) range.gte = toDecimal(query.minPrice);
      if (query.maxPrice) range.lte = toDecimal(query.maxPrice);
      // A product matches when one of its active variants has an effective price in the range.
      and.push({
        OR: [
          { basePrice: range, variants: { some: { isActive: true, price: null } } },
          { variants: { some: { isActive: true, price: range } } },
        ],
      });
    }
    return { AND: and };
  }

  // ─── Admin ────────────────────────────────────────────────

  async adminList(query: AdminProductsQuery) {
    const and: Prisma.ProductWhereInput[] = [{ deletedAt: null }];
    if (query.categoryId) and.push({ categoryId: query.categoryId });
    if (query.isActive !== undefined) and.push({ isActive: query.isActive });
    if (query.search) {
      and.push({
        OR: [
          { name: { contains: query.search, mode: 'insensitive' } },
          { variants: { some: { sku: { contains: query.search, mode: 'insensitive' } } } },
          { variants: { some: { barcode: query.search } } },
        ],
      });
    }
    if (query.onSale) and.push(onSaleWhere());
    if (query.lowStock) {
      and.push({
        variants: {
          some: {
            isActive: true,
            stockQuantity: { lte: this.prisma.productVariant.fields.lowStockThreshold },
          },
        },
      });
    }
    const where: Prisma.ProductWhereInput = { AND: and };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        select: ADMIN_PRODUCT_SELECT,
        orderBy: [{ updatedAt: 'desc' }],
        ...Paginated.window(query),
      }),
      this.prisma.product.count({ where }),
    ]);

    const items = rows.map((row) => {
      const {
        variants,
        images,
        description: _d,
        ...product
      } = toAdminProduct(row, this.images.url);
      return {
        ...product,
        variantCount: variants.length,
        sizes: [...new Set(variants.map((v) => v.size))],
        colors: [...new Set(variants.map((v) => v.color))],
        image: images[0] ?? null,
      };
    });
    return new Paginated(items, total, query);
  }

  async adminGet(id: string): Promise<AdminProduct> {
    const row = await this.prisma.product.findFirst({
      where: { id, deletedAt: null },
      select: ADMIN_PRODUCT_SELECT,
    });
    if (!row) throw productNotFound();
    return toAdminProduct(row, this.images.url);
  }

  /** TC03: "T-shirt, $10, stock 20" → saved, with opening stock recorded as a stock-in. */
  async create(actorId: string, input: CreateProduct): Promise<AdminProduct> {
    await this.assertCategory(input.categoryId);
    const slug =
      input.slug ??
      (await uniqueSlug(slugify(input.name), (candidate) => this.slugTaken(candidate)));

    const id = await this.prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          name: input.name,
          slug,
          description: input.description,
          categoryId: input.categoryId,
          basePrice: toDecimal(input.basePrice),
          isActive: input.isActive,
        },
        select: { id: true },
      });
      for (const variant of input.variants) {
        await this.createVariantTx(tx, product.id, slug, variant, actorId);
      }
      await this.audit.record(
        {
          userId: actorId,
          action: 'product.create',
          entity: 'product',
          entityId: product.id,
          after: { name: input.name, basePrice: input.basePrice, variants: input.variants.length },
        },
        tx,
      );
      return product.id;
    });

    await this.cache.invalidate();
    return this.adminGet(id);
  }

  /** TC04: price $10 → $12 shows the new price everywhere (cache invalidated). */
  /** Put a product on sale (or change its sale). Prices everywhere follow at once. */
  async setSale(actorId: string, id: string, input: Sale): Promise<AdminProduct> {
    const before = await this.prisma.product.findFirst({
      where: { id, deletedAt: null },
      select: { name: true, discountPercent: true, discountStartsAt: true, discountEndsAt: true },
    });
    if (!before) throw productNotFound();
    const data = {
      discountPercent: input.percent,
      discountStartsAt: input.startsAt ? new Date(input.startsAt) : null,
      discountEndsAt: input.endsAt ? new Date(input.endsAt) : null,
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.product.update({ where: { id }, data });
      await this.audit.record(
        {
          userId: actorId,
          action: 'product.sale_set',
          entity: 'product',
          entityId: id,
          before: {
            name: before.name,
            percent: before.discountPercent,
            startsAt: before.discountStartsAt?.toISOString() ?? null,
            endsAt: before.discountEndsAt?.toISOString() ?? null,
          },
          after: {
            percent: input.percent,
            startsAt: input.startsAt ?? null,
            endsAt: input.endsAt ?? null,
          },
        },
        tx,
      );
    });
    await this.cache.invalidate();
    return this.adminGet(id);
  }

  /** End a sale now: back to normal prices. */
  async endSale(actorId: string, id: string): Promise<AdminProduct> {
    const before = await this.prisma.product.findFirst({
      where: { id, deletedAt: null },
      select: { name: true, discountPercent: true },
    });
    if (!before) throw productNotFound();
    if (before.discountPercent) {
      await this.prisma.$transaction(async (tx) => {
        await tx.product.update({
          where: { id },
          data: { discountPercent: null, discountStartsAt: null, discountEndsAt: null },
        });
        await this.audit.record(
          {
            userId: actorId,
            action: 'product.sale_end',
            entity: 'product',
            entityId: id,
            before: { name: before.name, percent: before.discountPercent },
          },
          tx,
        );
      });
      await this.cache.invalidate();
    }
    return this.adminGet(id);
  }

  async update(actorId: string, id: string, input: UpdateProduct): Promise<AdminProduct> {
    const before = await this.prisma.product.findFirst({
      where: { id, deletedAt: null },
      select: {
        name: true,
        slug: true,
        basePrice: true,
        isActive: true,
        isFeatured: true,
        categoryId: true,
      },
    });
    if (!before) throw productNotFound();
    if (input.categoryId) await this.assertCategory(input.categoryId);

    const { basePrice, ...rest } = input;
    await this.prisma.$transaction(async (tx) => {
      await tx.product.update({
        where: { id },
        data: { ...rest, ...(basePrice && { basePrice: toDecimal(basePrice) }) },
      });
      await this.audit.record(
        {
          userId: actorId,
          action:
            basePrice && basePrice !== money(before.basePrice)
              ? 'product.price_change'
              : 'product.update',
          entity: 'product',
          entityId: id,
          before: { ...before, basePrice: money(before.basePrice) },
          after: input,
        },
        tx,
      );
    });

    await this.cache.invalidate();
    return this.adminGet(id);
  }

  /**
   * Soft delete: the product disappears everywhere, but past orders keep pointing at it.
   * Its slug is freed so a new product can use the same URL.
   */
  async remove(actorId: string, id: string): Promise<void> {
    const product = await this.prisma.product.findFirst({
      where: { id, deletedAt: null },
      select: { name: true, slug: true },
    });
    if (!product) throw productNotFound();

    await this.prisma.$transaction(async (tx) => {
      await tx.product.update({
        where: { id },
        data: {
          deletedAt: new Date(),
          isActive: false,
          slug: `${product.slug.slice(0, 80)}-deleted-${randomUUID().slice(0, 8)}`,
        },
      });
      await tx.productVariant.updateMany({ where: { productId: id }, data: { isActive: false } });
      await tx.cartItem.deleteMany({ where: { variant: { productId: id } } });
      await this.audit.record(
        {
          userId: actorId,
          action: 'product.delete',
          entity: 'product',
          entityId: id,
          before: product,
        },
        tx,
      );
    });
    await this.cache.invalidate();
  }

  // ─── Helpers shared with VariantsService ──────────────────

  /** Creates one variant (with a generated SKU when none is given) and its opening stock. */
  async createVariantTx(
    tx: Prisma.TransactionClient,
    productId: string,
    productSlug: string,
    input: CreateVariant,
    actorId: string,
  ) {
    const sku =
      input.sku ??
      (await uniqueSlug(this.skuBase(productSlug, input.color, input.size), async (candidate) =>
        Boolean(
          await tx.productVariant.findUnique({ where: { sku: candidate }, select: { id: true } }),
        ),
      ));

    const variant = await tx.productVariant.create({
      data: {
        productId,
        sku,
        size: input.size,
        color: input.color,
        price: input.price ? toDecimal(input.price) : null,
        lowStockThreshold: input.lowStockThreshold,
        barcode: input.barcode,
        stockQuantity: input.initialStock,
      },
      select: { id: true },
    });
    if (input.initialStock > 0) {
      await tx.stockMovement.create({
        data: {
          variantId: variant.id,
          type: StockMovementType.IN,
          quantity: input.initialStock,
          stockAfter: input.initialStock,
          reason: 'Opening stock',
          userId: actorId,
        },
      });
    }
    return variant;
  }

  /** "slim-fit-denim-jeans", "Navy Blue", "32" → "SFDJ-NAV-32" */
  private skuBase(productSlug: string, color: string, size: string): string {
    const initials = productSlug
      .split('-')
      .filter(Boolean)
      .map((word) => word[0])
      .join('')
      .toUpperCase()
      .slice(0, 6);
    const clean = (value: string, length: number) =>
      value
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, length) || 'X';
    return `${initials || 'P'}-${clean(color, 3)}-${clean(size, 6)}`;
  }

  private async slugTaken(candidate: string): Promise<boolean> {
    return Boolean(
      await this.prisma.product.findUnique({ where: { slug: candidate }, select: { id: true } }),
    );
  }

  private async assertCategory(categoryId: string): Promise<void> {
    const exists = await this.prisma.category.findUnique({
      where: { id: categoryId },
      select: { id: true },
    });
    if (!exists) {
      throw new AppError('CATEGORY_NOT_FOUND', 'Category not found.', HttpStatus.BAD_REQUEST);
    }
  }
}
