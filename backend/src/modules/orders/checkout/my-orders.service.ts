import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppError } from '../../../common/errors/app-error.js';
import { Paginated } from '../../../common/http/paginated.js';
import type { Env } from '../../../config/env.schema.js';
import { OrderStatus } from '../../../generated/prisma/enums.js';
import { CatalogCacheService } from '../../../infra/cache/catalog-cache.service.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';
import { AuditService } from '../../audit/audit.service.js';
import { orderNotFound } from '../admin-orders.service.js';
import {
  forCustomer,
  ORDER_DETAIL_SELECT,
  ORDER_LIST_SELECT,
  toOrderDetail,
  toOrderListItem,
  withPickupDue,
} from '../order-mappers.js';
import type { MyOrdersQuery } from './checkout.schemas.js';

/** A shopper's own orders. Another customer's order is simply "not found". */
@Injectable()
export class MyOrdersService {
  private readonly overdueDays: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CatalogCacheService,
    private readonly audit: AuditService,
    config: ConfigService<Env, true>,
  ) {
    this.overdueDays = config.get('PICKUP_OVERDUE_DAYS', { infer: true });
  }

  async list(userId: string, query: MyOrdersQuery) {
    const where = { customer: { userId } };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        select: ORDER_LIST_SELECT,
        orderBy: { createdAt: 'desc' },
        ...Paginated.window(query),
      }),
      this.prisma.order.count({ where }),
    ]);
    return new Paginated(
      rows.map((row) => forCustomer(withPickupDue(toOrderListItem(row), this.overdueDays))),
      total,
      query,
    );
  }

  async get(userId: string, orderId: string) {
    const row = await this.prisma.order.findFirst({
      where: { id: orderId, customer: { userId } },
      select: ORDER_DETAIL_SELECT,
    });
    if (!row) throw orderNotFound();
    return forCustomer(withPickupDue(toOrderDetail(row), this.overdueDays));
  }

  /**
   * Cancel an order that is still waiting for payment: its items go back on sale at once.
   * A paid order can never be cancelled (shop rule).
   */
  async cancel(userId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customer: { userId } },
      select: { id: true, orderNo: true, status: true },
    });
    if (!order) throw orderNotFound();

    const cancelled = await this.prisma.order.updateMany({
      where: { id: order.id, status: OrderStatus.PENDING_PAYMENT },
      data: { status: OrderStatus.CANCELLED },
    });
    if (cancelled.count === 0) {
      throw new AppError(
        'ORDER_CANNOT_BE_CANCELLED',
        order.status === OrderStatus.CANCELLED || order.status === OrderStatus.EXPIRED
          ? 'This order is already closed.'
          : 'A paid order cannot be cancelled. Please contact the shop.',
        HttpStatus.CONFLICT,
        { status: order.status },
      );
    }
    await this.audit.record({
      userId,
      action: 'order.cancel',
      entity: 'order',
      entityId: order.id,
      before: { status: order.status },
      after: { status: OrderStatus.CANCELLED },
    });
    await this.cache.invalidate();
    return this.get(userId, orderId);
  }
}
