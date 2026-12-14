import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppError } from '../../../common/errors/app-error.js';
import { money } from '../../../common/money.js';
import type { Env } from '../../../config/env.schema.js';
import { OrderChannel, OrderStatus } from '../../../generated/prisma/enums.js';
import { CatalogCacheService } from '../../../infra/cache/catalog-cache.service.js';
import { IdempotencyService } from '../../../infra/idempotency/idempotency.service.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';
import { AuditService } from '../../audit/audit.service.js';
import { CustomersService } from '../../customers/customers.service.js';
import { InventoryService } from '../../inventory/inventory.service.js';
import { mergeLines, priceLines } from '../order-lines.js';
import {
  forCustomer,
  ORDER_DETAIL_SELECT,
  sumLines,
  toOrderDetail,
  type CustomerOrderDetail,
} from '../order-mappers.js';
import { OrderNumberService } from '../order-number.service.js';
import type { Checkout } from './checkout.schemas.js';

/**
 * Online checkout: cart → order waiting for payment.
 *
 * The order HOLDS its items for CHECKOUT_HOLD_MINUTES (default 15): during that time nobody else
 * (online or at the counter) can buy them. Real stock is NOT reduced yet — only when the payment
 * arrives (rule 05). If the customer does not pay in time, the hold simply ends.
 */
@Injectable()
export class CheckoutService {
  private readonly holdMs: number;
  private readonly maxPending: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly customers: CustomersService,
    private readonly orderNumbers: OrderNumberService,
    private readonly idempotency: IdempotencyService,
    private readonly cache: CatalogCacheService,
    private readonly audit: AuditService,
    config: ConfigService<Env, true>,
  ) {
    this.holdMs = config.get('CHECKOUT_HOLD_MINUTES', { infer: true }) * 60_000;
    this.maxPending = config.get('MAX_PENDING_ORDERS_PER_CUSTOMER', { infer: true });
  }

  async checkout(
    userId: string,
    input: Checkout,
    idempotencyKey?: string,
  ): Promise<CustomerOrderDetail> {
    const orderId = await this.idempotency.run(`checkout:${userId}`, idempotencyKey, () =>
      this.placeOrder(userId, input),
    );
    const row = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      select: ORDER_DETAIL_SELECT,
    });
    return forCustomer(toOrderDetail(row));
  }

  private async placeOrder(userId: string, input: Checkout): Promise<string> {
    const cartItems = await this.prisma.cartItem.findMany({
      where: { cart: { userId } },
      select: { variantId: true, quantity: true },
    });
    if (cartItems.length === 0) {
      throw new AppError('CART_EMPTY', 'Your cart is empty.', HttpStatus.BAD_REQUEST);
    }

    const orderId = await this.prisma.$transaction(async (tx) => {
      const customer = await this.customers.ensureForUser(userId, tx);

      if (input.phone && input.phone !== customer.phone) {
        const owner = await tx.customer.findUnique({
          where: { phone: input.phone },
          select: { id: true },
        });
        if (owner && owner.id !== customer.id) {
          throw new AppError(
            'PHONE_IN_USE',
            'Another customer already uses this phone number.',
            HttpStatus.CONFLICT,
          );
        }
        await tx.customer.update({ where: { id: customer.id }, data: { phone: input.phone } });
      }
      if (!input.phone && !customer.phone) {
        throw new AppError(
          'PHONE_REQUIRED',
          'Please give a phone number so the shop can call you when your order is ready.',
          HttpStatus.BAD_REQUEST,
        );
      }

      const pending = await tx.order.count({
        where: {
          customerId: customer.id,
          status: OrderStatus.PENDING_PAYMENT,
          expiresAt: { gt: new Date() },
        },
      });
      if (pending >= this.maxPending) {
        throw new AppError(
          'TOO_MANY_PENDING_ORDERS',
          'You already have orders waiting for payment. Pay or cancel them first.',
          HttpStatus.CONFLICT,
          { pending },
        );
      }

      const lines = mergeLines(cartItems);
      // Locks the items and checks stock minus what others hold (rules 02 + 03).
      await this.inventory.lockAndCheckAvailable(tx, lines);
      const priced = await priceLines(tx, lines);
      const total = sumLines(priced);

      const now = new Date();
      const order = await tx.order.create({
        data: {
          orderNo: await this.orderNumbers.next(tx, now),
          channel: OrderChannel.ONLINE,
          status: OrderStatus.PENDING_PAYMENT,
          customerId: customer.id,
          subtotal: total,
          total,
          note: input.note,
          expiresAt: new Date(now.getTime() + this.holdMs),
          items: {
            create: priced.map(
              ({
                variantId,
                productName,
                sku,
                size,
                color,
                quantity,
                unitPrice,
                listPrice,
                lineTotal,
              }) => ({
                variantId,
                productName,
                sku,
                size,
                color,
                quantity,
                unitPrice,
                listPrice,
                lineTotal,
              }),
            ),
          },
        },
        select: { id: true, orderNo: true },
      });

      await tx.cartItem.deleteMany({ where: { cart: { userId } } });
      await this.audit.record(
        {
          userId,
          action: 'order.checkout',
          entity: 'order',
          entityId: order.id,
          after: { orderNo: order.orderNo, total: money(total), lines: priced.length },
        },
        tx,
      );
      return order.id;
    });

    await this.cache.invalidate(); // the store now shows fewer available
    return orderId;
  }
}
