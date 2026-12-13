import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppError } from '../../common/errors/app-error.js';
import { Paginated } from '../../common/http/paginated.js';
import { normalizePhone } from '../../common/phone.js';
import type { Env } from '../../config/env.schema.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { OrderChannel, OrderStatus } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  ORDER_DETAIL_SELECT,
  ORDER_LIST_SELECT,
  overdueBefore,
  toOrderDetail,
  toOrderListItem,
  WAITING_FOR_PICKUP,
  withPickupDue,
} from './order-mappers.js';
import type { AdminOrdersQuery } from './orders.schemas.js';

export const orderNotFound = () =>
  new AppError('ORDER_NOT_FOUND', 'Order not found.', HttpStatus.NOT_FOUND);

const pickupCodeNotFound = () =>
  new AppError(
    'PICKUP_CODE_NOT_FOUND',
    'No order has this pickup code. Check the code on the customer’s phone.',
    HttpStatus.NOT_FOUND,
  );

/**
 * Staff view of all orders, plus the pickup flow for online orders:
 * PAID → (packed) READY_FOR_PICKUP → (code checked, handed over) PICKED_UP.
 */
@Injectable()
export class AdminOrdersService {
  private readonly overdueDays: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    config: ConfigService<Env, true>,
  ) {
    this.overdueDays = config.get('PICKUP_OVERDUE_DAYS', { infer: true });
  }

  async list(query: AdminOrdersQuery) {
    const and: Prisma.OrderWhereInput[] = [];
    if (query.channel) and.push({ channel: query.channel });
    if (query.status) and.push({ status: query.status });
    if (query.from || query.to) and.push({ createdAt: { gte: query.from, lte: query.to } });
    if (query.customerId) and.push({ customerId: query.customerId });
    if (query.issue) and.push({ issue: query.issue === 'ANY' ? { not: null } : query.issue });
    if (query.overdue) and.push(this.overdueWhere());
    if (query.search) {
      const phone = normalizePhone(query.search);
      and.push({
        OR: [
          { orderNo: { contains: query.search, mode: 'insensitive' } },
          { pickupCode: query.search.toUpperCase().replace(/[\s-]/g, '') },
          { customer: { name: { contains: query.search, mode: 'insensitive' } } },
          ...(phone ? [{ customer: { phone } }] : []),
        ],
      });
    }
    const where: Prisma.OrderWhereInput = { AND: and };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        select: ORDER_LIST_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...Paginated.window(query),
      }),
      this.prisma.order.count({ where }),
    ]);
    return new Paginated(
      rows.map((row) => withPickupDue(toOrderListItem(row), this.overdueDays)),
      total,
      query,
    );
  }

  async get(id: string) {
    const row = await this.prisma.order.findUnique({ where: { id }, select: ORDER_DETAIL_SELECT });
    if (!row) throw orderNotFound();
    return withPickupDue(toOrderDetail(row), this.overdueDays);
  }

  /** Numbers for the staff home page badges. */
  async counts() {
    const now = new Date();
    const [toPrepare, readyForPickup, overdue, issues, awaitingPayment] =
      await this.prisma.$transaction([
        this.prisma.order.count({
          where: { channel: OrderChannel.ONLINE, status: OrderStatus.PAID },
        }),
        this.prisma.order.count({
          where: { channel: OrderChannel.ONLINE, status: OrderStatus.READY_FOR_PICKUP },
        }),
        this.prisma.order.count({ where: this.overdueWhere(now) }),
        this.prisma.order.count({ where: { issue: { not: null } } }),
        this.prisma.order.count({
          where: { status: OrderStatus.PENDING_PAYMENT, expiresAt: { gt: now } },
        }),
      ]);
    return { toPrepare, readyForPickup, overdue, issues, awaitingPayment };
  }

  /** The order is packed and waiting at the counter. Doing it twice is fine. */
  async markReady(staffId: string, id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      select: { channel: true, status: true },
    });
    if (!order) throw orderNotFound();
    if (order.channel === OrderChannel.ONLINE && order.status === OrderStatus.READY_FOR_PICKUP) {
      return this.get(id);
    }
    if (order.channel !== OrderChannel.ONLINE || order.status !== OrderStatus.PAID) {
      throw new AppError(
        'INVALID_ORDER_STATUS',
        'Only a paid online order can be marked ready for pickup.',
        HttpStatus.CONFLICT,
        { status: order.status, channel: order.channel },
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: { id, status: OrderStatus.PAID },
        data: { status: OrderStatus.READY_FOR_PICKUP, readyAt: new Date() },
      });
      if (count === 0) return; // someone else just did it (or handed it over)
      await this.audit.record(
        {
          userId: staffId,
          action: 'order.ready',
          entity: 'order',
          entityId: id,
          before: { status: OrderStatus.PAID },
          after: { status: OrderStatus.READY_FOR_PICKUP },
        },
        tx,
      );
    });
    return this.get(id);
  }

  /** Look up the order before handing it over: staff see the items to give. */
  async findByPickupCode(code: string) {
    const row = await this.prisma.order.findUnique({
      where: { pickupCode: code },
      select: { id: true },
    });
    if (!row) throw pickupCodeNotFound();
    return this.get(row.id);
  }

  /**
   * The customer shows the pickup code; staff hand the items over. Works from PAID too
   * (the customer arrived before the order was marked ready). Only once.
   */
  async pickup(staffId: string, code: string) {
    const order = await this.prisma.order.findUnique({
      where: { pickupCode: code },
      select: { id: true, status: true, pickedUpAt: true },
    });
    if (!order) throw pickupCodeNotFound();

    const done = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: { id: order.id, status: { in: WAITING_FOR_PICKUP } },
        data: { status: OrderStatus.PICKED_UP, pickedUpAt: new Date(), pickedUpById: staffId },
      });
      if (count === 0) return false;
      await this.audit.record(
        {
          userId: staffId,
          action: 'order.pickup',
          entity: 'order',
          entityId: order.id,
          before: { status: order.status },
          after: { status: OrderStatus.PICKED_UP },
        },
        tx,
      );
      return true;
    });

    if (!done) {
      const current = await this.get(order.id);
      if (current.status === OrderStatus.PICKED_UP) {
        throw new AppError(
          'ALREADY_PICKED_UP',
          'This order was already handed over.',
          HttpStatus.CONFLICT,
          { pickedUpAt: current.pickedUpAt, pickedUpBy: current.pickedUpBy?.name ?? null },
        );
      }
      throw new AppError(
        'INVALID_ORDER_STATUS',
        'This order is not paid, so it cannot be handed over.',
        HttpStatus.CONFLICT,
        { status: current.status },
      );
    }
    return this.get(order.id);
  }

  /** An admin records what was done about an issue (e.g. the refund) and clears it. */
  async resolveIssue(adminId: string, id: string, note: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      select: { issue: true },
    });
    if (!order) throw orderNotFound();
    if (!order.issue) {
      throw new AppError('NO_ISSUE', 'This order has no open issue.', HttpStatus.CONFLICT);
    }

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: { id, issue: order.issue },
        data: { issue: null },
      });
      if (count === 0) return;
      await this.audit.record(
        {
          userId: adminId,
          action: 'order.issue_resolved',
          entity: 'order',
          entityId: id,
          before: { issue: order.issue },
          after: { issue: null, note },
        },
        tx,
      );
    });
    return this.get(id);
  }

  private overdueWhere(now = new Date()): Prisma.OrderWhereInput {
    return {
      channel: OrderChannel.ONLINE,
      status: { in: WAITING_FOR_PICKUP },
      paidAt: { lte: overdueBefore(this.overdueDays, now) },
    };
  }
}
