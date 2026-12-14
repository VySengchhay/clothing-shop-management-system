import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error.js';
import { money } from '../../common/money.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { heldQuantities } from '../inventory/stock-holds.js';
import { priceOf, SALE_SELECT } from '../products/pricing.js';
import { ProductImageUrls } from '../products/product-image-urls.js';
import { MAX_CART_LINES, MAX_LINE_QUANTITY, type MergeCart } from './cart.schemas.js';

/**
 * OK: can be bought as is.
 * NOT_ENOUGH_STOCK: fewer available than in the cart (see `available`).
 * UNAVAILABLE: no longer sold (hidden, deleted) or sold out.
 */
export type CartLineStatus = 'OK' | 'NOT_ENOUGH_STOCK' | 'UNAVAILABLE';

const CART_ITEM_SELECT = {
  variantId: true,
  quantity: true,
  createdAt: true,
  variant: {
    select: {
      sku: true,
      size: true,
      color: true,
      price: true,
      stockQuantity: true,
      isActive: true,
      product: {
        select: {
          id: true,
          name: true,
          slug: true,
          basePrice: true,
          ...SALE_SELECT,
          isActive: true,
          deletedAt: true,
          images: {
            orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
            take: 1,
            select: { keyThumb: true },
          },
        },
      },
    },
  },
} as const satisfies Prisma.CartItemSelect;

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly images: ProductImageUrls,
  ) {}

  /** The cart with current prices and availability (stock minus units held for other customers). */
  async get(userId: string) {
    const cart = await this.prisma.cart.findUnique({
      where: { userId },
      select: { items: { select: CART_ITEM_SELECT, orderBy: { createdAt: 'asc' } } },
    });
    const items = cart?.items ?? [];
    const held = await heldQuantities(
      this.prisma,
      items.map((item) => item.variantId),
    );

    const lines = items.map((item) => {
      const { variant } = item;
      const { product } = variant;
      const forSale = variant.isActive && product.isActive && !product.deletedAt;
      const available = forSale
        ? Math.max(0, variant.stockQuantity - (held.get(item.variantId) ?? 0))
        : 0;
      const { price: unitPrice, listPrice, percent } = priceOf(variant.price, product);
      const status: CartLineStatus =
        !forSale || available === 0
          ? 'UNAVAILABLE'
          : item.quantity > available
            ? 'NOT_ENOUGH_STOCK'
            : 'OK';
      return {
        variantId: item.variantId,
        productId: product.id,
        productName: product.name,
        slug: product.slug,
        sku: variant.sku,
        size: variant.size,
        color: variant.color,
        image: product.images[0] ? this.images.url(product.images[0].keyThumb) : null,
        quantity: item.quantity,
        unitPrice: money(unitPrice),
        /** Before the sale (only when on sale). */
        listPrice: percent ? money(listPrice) : null,
        lineTotal: money(unitPrice.times(item.quantity)),
        available: Math.min(available, MAX_LINE_QUANTITY),
        status,
        _total: unitPrice.times(item.quantity),
      };
    });

    const buyable = lines.filter((line) => line.status === 'OK');
    return {
      items: lines.map(({ _total, ...line }) => line),
      itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
      subtotal: money(buyable.reduce((sum, line) => sum.plus(line._total), new Prisma.Decimal(0))),
      /** False while a line needs fixing (reduce the quantity or remove it). */
      canCheckout: lines.length > 0 && buyable.length === lines.length,
    };
  }

  /** Set one line's quantity (0 removes it). */
  async setQuantity(userId: string, variantId: string, quantity: number) {
    if (quantity === 0) return this.remove(userId, variantId);
    await this.assertForSale(variantId);

    const cart = await this.ensureCart(userId);
    const lines = await this.prisma.cartItem.count({ where: { cartId: cart.id } });
    const exists = await this.prisma.cartItem.findUnique({
      where: { cartId_variantId: { cartId: cart.id, variantId } },
      select: { id: true },
    });
    if (!exists && lines >= MAX_CART_LINES) {
      throw new AppError(
        'CART_FULL',
        `A cart can hold up to ${MAX_CART_LINES} different items.`,
        HttpStatus.CONFLICT,
      );
    }
    await this.prisma.cartItem.upsert({
      where: { cartId_variantId: { cartId: cart.id, variantId } },
      update: { quantity },
      create: { cartId: cart.id, variantId, quantity },
    });
    return this.get(userId);
  }

  async remove(userId: string, variantId: string) {
    await this.prisma.cartItem.deleteMany({ where: { cart: { userId }, variantId } });
    return this.get(userId);
  }

  async clear(userId: string) {
    await this.prisma.cartItem.deleteMany({ where: { cart: { userId } } });
    return this.get(userId);
  }

  /** Guest cart from the browser → account cart. Unknown or unavailable items are skipped. */
  async merge(userId: string, input: MergeCart) {
    const cart = await this.ensureCart(userId);
    const variantIds = input.items.map((item) => item.variantId);
    const valid = new Set(
      (
        await this.prisma.productVariant.findMany({
          where: {
            id: { in: variantIds },
            isActive: true,
            product: { isActive: true, deletedAt: null },
          },
          select: { id: true },
        })
      ).map((variant) => variant.id),
    );

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.cartItem.findMany({
        where: { cartId: cart.id },
        select: { variantId: true, quantity: true },
      });
      const current = new Map(existing.map((item) => [item.variantId, item.quantity]));
      for (const item of input.items) {
        if (!valid.has(item.variantId)) continue;
        if (!current.has(item.variantId) && current.size >= MAX_CART_LINES) break;
        const quantity = Math.min(
          MAX_LINE_QUANTITY,
          (current.get(item.variantId) ?? 0) + item.quantity,
        );
        current.set(item.variantId, quantity);
        await tx.cartItem.upsert({
          where: { cartId_variantId: { cartId: cart.id, variantId: item.variantId } },
          update: { quantity },
          create: { cartId: cart.id, variantId: item.variantId, quantity },
        });
      }
    });
    return this.get(userId);
  }

  private async ensureCart(userId: string) {
    return this.prisma.cart.upsert({
      where: { userId },
      update: {},
      create: { userId },
      select: { id: true },
    });
  }

  private async assertForSale(variantId: string): Promise<void> {
    const variant = await this.prisma.productVariant.findFirst({
      where: { id: variantId, isActive: true, product: { isActive: true, deletedAt: null } },
      select: { id: true },
    });
    if (!variant) {
      throw new AppError('ITEM_NOT_AVAILABLE', 'This item is not for sale.', HttpStatus.CONFLICT, {
        variantId,
      });
    }
  }
}
