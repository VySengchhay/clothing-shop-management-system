import { HttpStatus, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AppError } from '../../common/errors/app-error.js';
import { Paginated } from '../../common/http/paginated.js';
import { money, toDecimal } from '../../common/money.js';
import { slugify, uniqueSlug } from '../../common/slug.js';
import { Prisma } from '../../generated/prisma/client.js';
import { StockMovementType } from '../../generated/prisma/enums.js';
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
  CreateProduct,
  CreateVariant,
  StoreFiltersQuery,
  StoreProductsQuery,
  UpdateProduct,
} from './products.schemas.js';
import { ProductImageUrls } from './product-image-urls.js';

export const productNotFound = () =>
  new AppError('PRODUCT_NOT_FOUND', 'Product not found.', HttpStatus.NOT_FOUND);

export interface StoreFilters {
  sizes: string[];
  colors: string[];
  price: { min: string | null; max: string | null };
}

const LETTER_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'];

/** XS < S < M < L < XL; 24 < 26 < 28; 4Y < 6Y < 10Y; anything else alphabetically, last. */
export function compareSizes(a: string, b: string): number {
  const rank = (size: string): [number, number, string] => {
    const letter = LETTER_SIZES.indexOf(size.toUpperCase());
    if (letter >= 0) return [0, letter, size];
    const number = /^(\d+(?:\.\d+)?)\s*([a-z]*)$/i.exec(size);
    if (number) return [number[2] ? 2 : 1, Number(number[1]), size];
    return [3, 0, size];
  };
  const [ga, na, sa] = rank(a);
  const [gb, nb, sb] = rank(b);
  return ga - gb || na - nb || sa.localeCompare(sb);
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
  async update(actorId: string, id: string, input: UpdateProduct): Promise<AdminProduct> {
    const before = await this.prisma.product.findFirst({
      where: { id, deletedAt: null },
      select: { name: true, slug: true, basePrice: true, isActive: true, categoryId: true },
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
