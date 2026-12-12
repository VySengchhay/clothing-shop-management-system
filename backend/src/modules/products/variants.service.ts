import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error.js';
import { money, toDecimal } from '../../common/money.js';
import { CatalogCacheService } from '../../infra/cache/catalog-cache.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ADMIN_VARIANT_SELECT, toAdminVariant, type AdminVariant } from './product-mappers.js';
import type { CreateVariant, UpdateVariant } from './products.schemas.js';
import { productNotFound, ProductsService } from './products.service.js';

const variantNotFound = () =>
  new AppError('VARIANT_NOT_FOUND', 'Variant not found.', HttpStatus.NOT_FOUND);

/**
 * Sizes and colors of a product. Stock quantity is NOT changed here: it only moves through
 * inventory (stock-in, adjustment) and sales, so every change has a StockMovement.
 */
@Injectable()
export class VariantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    private readonly cache: CatalogCacheService,
    private readonly audit: AuditService,
  ) {}

  async create(actorId: string, productId: string, input: CreateVariant): Promise<AdminVariant> {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: { slug: true, basePrice: true },
    });
    if (!product) throw productNotFound();

    const variant = await this.prisma.$transaction(async (tx) => {
      const created = await this.products.createVariantTx(
        tx,
        productId,
        product.slug,
        input,
        actorId,
      );
      await this.audit.record(
        {
          userId: actorId,
          action: 'variant.create',
          entity: 'product_variant',
          entityId: created.id,
          after: {
            productId,
            size: input.size,
            color: input.color,
            initialStock: input.initialStock,
          },
        },
        tx,
      );
      return tx.productVariant.findUniqueOrThrow({
        where: { id: created.id },
        select: ADMIN_VARIANT_SELECT,
      });
    });
    await this.cache.invalidate();
    return toAdminVariant(variant, product.basePrice);
  }

  async update(actorId: string, id: string, input: UpdateVariant): Promise<AdminVariant> {
    const before = await this.prisma.productVariant.findFirst({
      where: { id, product: { deletedAt: null } },
      select: { ...ADMIN_VARIANT_SELECT, product: { select: { basePrice: true } } },
    });
    if (!before) throw variantNotFound();

    const { price, ...rest } = input;
    const after = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.productVariant.update({
        where: { id },
        data: {
          ...rest,
          ...(price !== undefined && { price: price === null ? null : toDecimal(price) }),
        },
        select: ADMIN_VARIANT_SELECT,
      });
      await this.audit.record(
        {
          userId: actorId,
          action: price !== undefined ? 'variant.price_change' : 'variant.update',
          entity: 'product_variant',
          entityId: id,
          before: {
            sku: before.sku,
            size: before.size,
            color: before.color,
            price: before.price ? money(before.price) : null,
            isActive: before.isActive,
          },
          after: input,
        },
        tx,
      );
      return updated;
    });
    await this.cache.invalidate();
    return toAdminVariant(after, before.product.basePrice);
  }

  /** A variant that was ever sold cannot be deleted (receipts point at it): deactivate it instead. */
  async remove(actorId: string, id: string): Promise<void> {
    const variant = await this.prisma.productVariant.findUnique({
      where: { id },
      select: { sku: true, productId: true, _count: { select: { orderItems: true } } },
    });
    if (!variant) throw variantNotFound();
    if (variant._count.orderItems > 0) {
      throw new AppError(
        'VARIANT_HAS_SALES',
        'This size/color was already sold, so it cannot be deleted. Set isActive=false to hide it.',
        HttpStatus.CONFLICT,
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.productVariant.delete({ where: { id } });
      await this.audit.record(
        {
          userId: actorId,
          action: 'variant.delete',
          entity: 'product_variant',
          entityId: id,
          before: { sku: variant.sku, productId: variant.productId },
        },
        tx,
      );
    });
    await this.cache.invalidate();
  }
}
