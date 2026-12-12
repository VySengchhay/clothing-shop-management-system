import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { Redis } from 'ioredis';
import { AppError } from '../../../common/errors/app-error.js';
import { money, toDecimal } from '../../../common/money.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import {
  OrderChannel,
  OrderStatus,
  PaymentProvider,
  PaymentStatus,
  StockMovementType,
} from '../../../generated/prisma/enums.js';
import { CatalogCacheService } from '../../../infra/cache/catalog-cache.service.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';
import { REDIS } from '../../../infra/redis/redis.module.js';
import { AuditService } from '../../audit/audit.service.js';
import { InventoryService } from '../../inventory/inventory.service.js';
import { mergeLines, priceLines } from '../order-lines.js';
import {
  ORDER_DETAIL_SELECT,
  sumLines,
  toOrderDetail,
  type OrderDetail,
} from '../order-mappers.js';
import { OrderNumberService } from '../order-number.service.js';
import type { CreateSale } from './pos.schemas.js';

const IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60;
const IN_PROGRESS = 'in-progress';

/**
 * Counter sale (system analysis, process 4.0):
 *   select products & quantities → validate → check stock → total = Σ qty × price →
 *   save sale + details → reduce stock → receipt.
 * Everything happens in ONE transaction: if any item is short, nothing is sold.
 * A counter sale is paid and handed over at once, so it goes straight to PICKED_UP.
 */
@Injectable()
export class PosService {
  private readonly logger = new Logger(PosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly orderNumbers: OrderNumberService,
    private readonly cache: CatalogCacheService,
    private readonly audit: AuditService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async createSale(
    cashierId: string,
    input: CreateSale,
    idempotencyKey?: string,
  ): Promise<OrderDetail> {
    if (!idempotencyKey) return this.sell(cashierId, input);

    // Same key again (double click, retry) → the same sale, never a second one.
    const key = `pos:sale:${cashierId}:${idempotencyKey}`;
    const claimed = await this.redis.set(key, IN_PROGRESS, 'EX', IDEMPOTENCY_TTL_SECONDS, 'NX');
    if (claimed !== 'OK') {
      const existing = await this.redis.get(key);
      if (existing && existing !== IN_PROGRESS) return this.getSale(existing);
      throw new AppError(
        'SALE_IN_PROGRESS',
        'This sale is already being saved. Please wait a moment.',
        HttpStatus.CONFLICT,
      );
    }
    try {
      const sale = await this.sell(cashierId, input);
      await this.redis.set(key, sale.id, 'EX', IDEMPOTENCY_TTL_SECONDS);
      return sale;
    } catch (error) {
      await this.redis.del(key); // a failed sale may be retried with the same key
      throw error;
    }
  }

  /** Scanner / quick entry: exact barcode or SKU → the item with price and stock. */
  async scan(code: string) {
    const variant = await this.prisma.productVariant.findFirst({
      where: {
        OR: [{ barcode: code }, { sku: { equals: code, mode: 'insensitive' } }],
        product: { deletedAt: null },
      },
      select: {
        id: true,
        sku: true,
        barcode: true,
        size: true,
        color: true,
        price: true,
        stockQuantity: true,
        isActive: true,
        product: { select: { id: true, name: true, basePrice: true, isActive: true } },
      },
    });
    if (!variant) {
      throw new AppError(
        'ITEM_NOT_FOUND',
        `No item with barcode or SKU "${code}".`,
        HttpStatus.NOT_FOUND,
      );
    }
    return {
      variantId: variant.id,
      productId: variant.product.id,
      productName: variant.product.name,
      sku: variant.sku,
      barcode: variant.barcode,
      size: variant.size,
      color: variant.color,
      price: money(variant.price ?? variant.product.basePrice),
      stockQuantity: variant.stockQuantity,
      forSale: variant.isActive && variant.product.isActive,
    };
  }

  private async sell(cashierId: string, input: CreateSale): Promise<OrderDetail> {
    const lines = mergeLines(input.items);
    const cashReceived = toDecimal(input.payment.cashReceived);

    const orderId = await this.prisma.$transaction(async (tx) => {
      const priced = await priceLines(tx, lines);
      const total = sumLines(priced);

      if (cashReceived.lessThan(total)) {
        throw new AppError(
          'CASH_NOT_ENOUGH',
          `The total is $${money(total)} but only $${money(cashReceived)} was received.`,
          HttpStatus.BAD_REQUEST,
          { total: money(total), cashReceived: money(cashReceived) },
        );
      }

      const customerId = await this.resolveCustomer(tx, input);
      const now = new Date();
      const order = await tx.order.create({
        data: {
          orderNo: await this.orderNumbers.next(tx, now),
          channel: OrderChannel.POS,
          status: OrderStatus.PICKED_UP,
          customerId,
          createdById: cashierId,
          pickedUpById: cashierId,
          subtotal: total,
          total,
          note: input.note,
          paidAt: now,
          pickedUpAt: now,
          items: {
            create: priced.map(
              ({ variantId, productName, sku, size, color, quantity, unitPrice, lineTotal }) => ({
                variantId,
                productName,
                sku,
                size,
                color,
                quantity,
                unitPrice,
                lineTotal,
              }),
            ),
          },
          payments: {
            create: {
              provider: PaymentProvider.CASH,
              status: PaymentStatus.PAID,
              amount: total,
              cashReceived,
              paidAt: now,
            },
          },
        },
        select: { id: true, orderNo: true },
      });

      // Rules 03 + 05: stock goes down only now, in the same transaction, never below 0.
      // Sorted by variant so two sales of the same items lock rows in the same order (no deadlock).
      for (const line of [...priced].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
        await this.inventory.applyMovement(tx, {
          variantId: line.variantId,
          delta: -line.quantity,
          type: StockMovementType.SALE,
          reason: `POS sale ${order.orderNo}`,
          orderId: order.id,
          userId: cashierId,
        });
      }

      await this.audit.record(
        {
          userId: cashierId,
          action: 'order.pos_sale',
          entity: 'order',
          entityId: order.id,
          after: { orderNo: order.orderNo, total: money(total), lines: priced.length },
        },
        tx,
      );
      return order.id;
    });

    await this.cache.invalidate();
    return this.getSale(orderId);
  }

  private async resolveCustomer(
    tx: Prisma.TransactionClient,
    input: CreateSale,
  ): Promise<string | null> {
    if (input.customerId) {
      const exists = await tx.customer.findUnique({
        where: { id: input.customerId },
        select: { id: true },
      });
      if (!exists) {
        throw new AppError('CUSTOMER_NOT_FOUND', 'Customer not found.', HttpStatus.BAD_REQUEST);
      }
      return exists.id;
    }
    if (input.newCustomer) {
      if (input.newCustomer.phone) {
        // Already a customer with this phone? Use them instead of failing the sale.
        const known = await tx.customer.findUnique({
          where: { phone: input.newCustomer.phone },
          select: { id: true },
        });
        if (known) return known.id;
      }
      const created = await tx.customer.create({ data: input.newCustomer, select: { id: true } });
      return created.id;
    }
    return null;
  }

  private async getSale(orderId: string): Promise<OrderDetail> {
    const row = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      select: ORDER_DETAIL_SELECT,
    });
    return toOrderDetail(row);
  }
}
