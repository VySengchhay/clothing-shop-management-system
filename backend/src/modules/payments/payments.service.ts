import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { randomInt } from 'node:crypto';
import { AppError } from '../../common/errors/app-error.js';
import { money } from '../../common/money.js';
import type { Env } from '../../config/env.schema.js';
import { Prisma } from '../../generated/prisma/client.js';
import {
  OrderStatus,
  PaymentProvider,
  PaymentStatus,
  StockMovementType,
} from '../../generated/prisma/enums.js';
import { CatalogCacheService } from '../../infra/cache/catalog-cache.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { REDIS } from '../../infra/redis/redis.module.js';
import { AuditService } from '../audit/audit.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { effectiveStatus } from '../orders/order-mappers.js';
import { BakongMockGateway } from './bakong/bakong-mock.gateway.js';
import {
  BAKONG_GATEWAY,
  type BakongCheckResult,
  type BakongGateway,
  type BakongTransaction,
} from './bakong/bakong.types.js';
import { generateKhqr } from './khqr/khqr.js';

/** Order issues staff must handle by hand (shown on the admin order page). */
export const OrderIssue = {
  /** Paid after the hold ended, and the item was sold meanwhile → refund the customer. */
  PAID_BUT_OUT_OF_STOCK: 'PAID_BUT_OUT_OF_STOCK',
  /** Bakong reports a different amount, currency or receiving account than the order. */
  PAYMENT_MISMATCH: 'PAYMENT_MISMATCH',
} as const;

/** Unambiguous characters for pickup codes (no 0/O, 1/I/L). */
const PICKUP_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PICKUP_LENGTH = 6;
/** The status endpoint asks Bakong at most this often per payment (the frontend polls). */
const ON_DEMAND_CHECK_SECONDS = 3;
/** At least this much time must be left on the order to show a QR. */
const MIN_SECONDS_TO_PAY = 30;

export interface BakongPaymentView {
  paymentId: string;
  orderId: string;
  orderNo: string;
  status: PaymentStatus;
  amount: string;
  currency: string;
  /** Render this string as a QR code (e.g. with the "qrcode" npm package). */
  qr: string;
  md5: string;
  expiresAt: string;
  merchantName: string;
  mode: 'mock' | 'live';
}

export interface PaymentStatusView {
  orderId: string;
  orderNo: string;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus | null;
  paidAt: string | null;
  /** Show it to the customer once paid: staff ask for it at pickup. */
  pickupCode: string | null;
  expiresAt: string | null;
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly accountId: string;
  private readonly merchantName: string;
  private readonly merchantCity: string;
  private readonly lateGraceMs: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly cache: CatalogCacheService,
    private readonly audit: AuditService,
    @Inject(BAKONG_GATEWAY) private readonly gateway: BakongGateway,
    @Inject(REDIS) private readonly redis: Redis,
    config: ConfigService<Env, true>,
  ) {
    this.accountId = config.get('BAKONG_ACCOUNT_ID', { infer: true }) ?? 'clothing_shop@mock';
    this.merchantName = config.get('BAKONG_MERCHANT_NAME', { infer: true });
    this.merchantCity = config.get('BAKONG_MERCHANT_CITY', { infer: true });
    this.lateGraceMs = config.get('PAYMENT_LATE_GRACE_MINUTES', { infer: true }) * 60_000;
  }

  get mode(): 'mock' | 'live' {
    return this.gateway.mode;
  }

  // ─── Shopper ──────────────────────────────────────────────

  /**
   * The KHQR to scan for an order waiting for payment. Asking again returns the same QR
   * (one payment per order), so a page refresh never creates a second payment.
   */
  async startBakong(userId: string, orderId: string): Promise<BakongPaymentView> {
    const order = await this.findOwnOrder(userId, orderId);
    const status = effectiveStatus(order.status, order.expiresAt);
    if (status !== OrderStatus.PENDING_PAYMENT) {
      throw new AppError(
        status === OrderStatus.EXPIRED ? 'ORDER_EXPIRED' : 'ORDER_NOT_PAYABLE',
        status === OrderStatus.EXPIRED
          ? 'The time to pay this order has passed. Please order again.'
          : 'This order is not waiting for payment.',
        HttpStatus.CONFLICT,
        { status },
      );
    }
    const now = new Date();
    if (!order.expiresAt || order.expiresAt.getTime() - now.getTime() < MIN_SECONDS_TO_PAY * 1000) {
      throw new AppError(
        'ORDER_EXPIRED',
        'Too little time is left to pay. Please order again.',
        HttpStatus.CONFLICT,
      );
    }

    const existing = await this.prisma.payment.findFirst({
      where: { orderId, provider: PaymentProvider.BAKONG, status: PaymentStatus.PENDING },
    });
    if (existing?.qrString && existing.externalRef) return this.toView(existing, order.orderNo);

    const khqr = generateKhqr({
      bakongAccountId: this.accountId,
      merchantName: this.merchantName,
      merchantCity: this.merchantCity,
      amount: money(order.total),
      billNumber: order.orderNo,
      storeLabel: this.merchantName,
      terminalLabel: 'Online',
      createdAt: now,
      expiresAt: order.expiresAt,
    });

    try {
      const payment = await this.prisma.payment.create({
        data: {
          orderId,
          provider: PaymentProvider.BAKONG,
          status: PaymentStatus.PENDING,
          amount: order.total,
          currency: order.currency,
          externalRef: khqr.md5,
          qrString: khqr.qr,
          expiresAt: order.expiresAt,
        },
      });
      return this.toView(payment, order.orderNo);
    } catch (error) {
      // Two tabs asked at the same moment: return the one that won.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const winner = await this.prisma.payment.findFirstOrThrow({
          where: { orderId, provider: PaymentProvider.BAKONG, status: PaymentStatus.PENDING },
        });
        return this.toView(winner, order.orderNo);
      }
      throw error;
    }
  }

  /**
   * Polled by the payment page every few seconds. Also asks Bakong right away (at most every
   * 3 s per payment), so the customer sees "Paid" within seconds, not at the next background run.
   */
  async status(userId: string, orderId: string): Promise<PaymentStatusView> {
    await this.findOwnOrder(userId, orderId);
    const pending = await this.prisma.payment.findFirst({
      where: { orderId, provider: PaymentProvider.BAKONG, status: PaymentStatus.PENDING },
      select: { id: true },
    });
    if (pending) {
      const fresh = await this.redis.set(
        `payments:on-demand:${pending.id}`,
        '1',
        'EX',
        ON_DEMAND_CHECK_SECONDS,
        'NX',
      );
      if (fresh === 'OK') await this.check(pending.id);
    }
    return this.statusView(orderId);
  }

  /** Mock mode only: the "I paid" test button. */
  async simulatePaid(userId: string, orderId: string): Promise<PaymentStatusView> {
    if (!(this.gateway instanceof BakongMockGateway)) {
      throw new AppError('NOT_FOUND', 'Not found.', HttpStatus.NOT_FOUND);
    }
    await this.findOwnOrder(userId, orderId);
    const payment = await this.prisma.payment.findFirst({
      where: { orderId, provider: PaymentProvider.BAKONG, status: PaymentStatus.PENDING },
    });
    if (!payment?.externalRef) {
      throw new AppError(
        'NO_PENDING_PAYMENT',
        'Show the QR first (POST …/pay/bakong).',
        HttpStatus.CONFLICT,
      );
    }
    await this.gateway.simulatePaid(payment.externalRef, {
      fromAccountId: 'customer@mock',
      toAccountId: this.accountId,
      currency: payment.currency,
      amount: Number(payment.amount),
      description: 'Mock payment',
      createdDateMs: Date.now(),
      acknowledgedDateMs: Date.now(),
    });
    await this.check(payment.id);
    return this.statusView(orderId);
  }

  // ─── Background jobs ──────────────────────────────────────

  /**
   * Asks Bakong about every QR that could still be paid: pending ones, plus those whose order
   * expired less than PAYMENT_LATE_GRACE_MINUTES ago (customers who pay late are not lost).
   * Oldest-checked first, 50 per run.
   */
  async checkOpenPayments(limit = 50): Promise<number> {
    const since = new Date(Date.now() - this.lateGraceMs);
    const payments = await this.prisma.payment.findMany({
      where: {
        provider: PaymentProvider.BAKONG,
        status: { in: [PaymentStatus.PENDING, PaymentStatus.EXPIRED] },
        expiresAt: { gt: since },
      },
      orderBy: [{ lastCheckedAt: { sort: 'asc', nulls: 'first' } }],
      take: limit,
      select: { id: true },
    });
    for (const payment of payments) {
      await this.check(payment.id);
    }
    return payments.length;
  }

  /**
   * Unpaid orders whose time is up become EXPIRED (their items were already free again; this
   * makes it official and refreshes the store). Their QRs become EXPIRED too, but are still
   * checked during the grace period.
   */
  async expireOrders(): Promise<number> {
    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      const expired = await tx.order.updateMany({
        where: { status: OrderStatus.PENDING_PAYMENT, expiresAt: { lte: now } },
        data: { status: OrderStatus.EXPIRED },
      });
      await tx.payment.updateMany({
        where: {
          status: PaymentStatus.PENDING,
          order: { status: { in: [OrderStatus.EXPIRED, OrderStatus.CANCELLED] } },
        },
        data: { status: PaymentStatus.EXPIRED },
      });
      return expired.count;
    });
    if (result > 0) {
      this.logger.log({ count: result }, 'Expired unpaid orders');
      await this.cache.invalidate();
    }
    return result;
  }

  // ─── Core ─────────────────────────────────────────────────

  /** One Bakong check for one payment; confirms the order when Bakong says it is paid. */
  async check(paymentId: string): Promise<void> {
    const payment = await this.prisma.payment.update({
      where: { id: paymentId },
      data: { lastCheckedAt: new Date() },
      select: { externalRef: true },
    });
    if (!payment.externalRef) return;

    let result: BakongCheckResult;
    try {
      result = await this.gateway.checkByMd5(payment.externalRef);
    } catch (error) {
      result = { status: 'UNKNOWN', reason: (error as Error).message };
    }
    if (result.status === 'UNKNOWN') {
      this.logger.warn({ paymentId, reason: result.reason }, 'Bakong check failed, will retry');
      return;
    }
    if (result.status === 'PAID') {
      await this.confirm(paymentId, result.transaction);
    }
  }

  /**
   * Bakong says the QR was paid. In ONE transaction:
   *  1. mark the payment PAID (once — a second confirmation changes nothing),
   *  2. check the money matches the order (amount, currency, our account),
   *  3. take the stock (rule 05: stock goes down only now),
   *  4. order → PAID with a pickup code.
   * If the customer paid after the hold ended and the item is gone, the order is flagged
   * PAID_BUT_OUT_OF_STOCK for a manual refund instead of overselling.
   */
  async confirm(paymentId: string, transaction: BakongTransaction): Promise<void> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.payment.updateMany({
        where: { id: paymentId, status: { in: [PaymentStatus.PENDING, PaymentStatus.EXPIRED] } },
        data: {
          status: PaymentStatus.PAID,
          paidAt: new Date(transaction.acknowledgedDateMs ?? Date.now()),
          rawResponse: transaction as unknown as Prisma.InputJsonValue,
        },
      });
      if (claimed.count === 0) return 'ALREADY_DONE' as const;

      const payment = await tx.payment.findUniqueOrThrow({
        where: { id: paymentId },
        include: { order: { include: { items: true } } },
      });
      const order = payment.order;

      const matches =
        transaction.toAccountId === this.accountId &&
        transaction.currency === order.currency &&
        new Prisma.Decimal(transaction.amount).equals(order.total);
      if (!matches) {
        await tx.order.update({
          where: { id: order.id },
          data: { issue: OrderIssue.PAYMENT_MISMATCH },
        });
        await this.audit.record(
          {
            userId: null,
            action: 'payment.mismatch',
            entity: 'order',
            entityId: order.id,
            after: {
              expected: {
                amount: money(order.total),
                currency: order.currency,
                to: this.accountId,
              },
              received: { ...transaction },
            },
          },
          tx,
        );
        return 'MISMATCH' as const;
      }

      if (order.status === OrderStatus.PAID || order.paidAt) return 'ALREADY_DONE' as const;

      const lines = order.items.map((item) => ({
        variantId: item.variantId,
        quantity: item.quantity,
      }));
      try {
        // Its own hold does not count against it; everyone else's does.
        await this.inventory.lockAndCheckAvailable(tx, lines, { excludeOrderId: order.id });
      } catch (error) {
        if (error instanceof AppError && error.code === 'INSUFFICIENT_STOCK') {
          await tx.order.update({
            where: { id: order.id },
            data: { issue: OrderIssue.PAID_BUT_OUT_OF_STOCK, paidAt: new Date() },
          });
          await this.audit.record(
            {
              userId: null,
              action: 'payment.paid_out_of_stock',
              entity: 'order',
              entityId: order.id,
              after: { previousStatus: order.status },
            },
            tx,
          );
          return 'OUT_OF_STOCK' as const;
        }
        throw error;
      }

      for (const line of [...lines].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
        await this.inventory.applyMovement(tx, {
          variantId: line.variantId,
          delta: -line.quantity,
          type: StockMovementType.SALE,
          reason: `Online sale ${order.orderNo} (Bakong)`,
          orderId: order.id,
        });
      }

      await tx.order.update({
        where: { id: order.id },
        data: {
          status: OrderStatus.PAID,
          paidAt: new Date(),
          pickupCode: await this.newPickupCode(tx),
          // Paid late but stock was still there: fine, nothing for staff to do.
          issue: null,
        },
      });
      await this.audit.record(
        {
          userId: null,
          action: 'order.paid',
          entity: 'order',
          entityId: order.id,
          after: {
            orderNo: order.orderNo,
            provider: 'BAKONG',
            hash: transaction.hash,
            previousStatus: order.status,
          },
        },
        tx,
      );
      return 'PAID' as const;
    });

    if (outcome !== 'ALREADY_DONE') {
      this.logger.log({ paymentId, outcome }, 'Bakong payment confirmed');
      await this.cache.invalidate();
    }
  }

  // ─── Helpers ──────────────────────────────────────────────

  private async newPickupCode(tx: Prisma.TransactionClient): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = Array.from(
        { length: PICKUP_LENGTH },
        () => PICKUP_ALPHABET[randomInt(PICKUP_ALPHABET.length)],
      ).join('');
      const taken = await tx.order.findUnique({
        where: { pickupCode: code },
        select: { id: true },
      });
      if (!taken) return code;
    }
    throw new Error('Could not find a free pickup code');
  }

  private async findOwnOrder(userId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customer: { userId } },
      select: {
        id: true,
        orderNo: true,
        status: true,
        total: true,
        currency: true,
        expiresAt: true,
      },
    });
    if (!order) throw new AppError('ORDER_NOT_FOUND', 'Order not found.', HttpStatus.NOT_FOUND);
    return order;
  }

  private async statusView(orderId: string): Promise<PaymentStatusView> {
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      select: {
        id: true,
        orderNo: true,
        status: true,
        expiresAt: true,
        paidAt: true,
        pickupCode: true,
        payments: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true } },
      },
    });
    return {
      orderId: order.id,
      orderNo: order.orderNo,
      orderStatus: effectiveStatus(order.status, order.expiresAt),
      paymentStatus: order.payments[0]?.status ?? null,
      paidAt: order.paidAt?.toISOString() ?? null,
      pickupCode: order.pickupCode,
      expiresAt: order.expiresAt?.toISOString() ?? null,
    };
  }

  private toView(
    payment: {
      id: string;
      orderId: string;
      status: PaymentStatus;
      amount: Prisma.Decimal;
      currency: string;
      qrString: string | null;
      externalRef: string | null;
      expiresAt: Date | null;
    },
    orderNo: string,
  ): BakongPaymentView {
    return {
      paymentId: payment.id,
      orderId: payment.orderId,
      orderNo,
      status: payment.status,
      amount: money(payment.amount),
      currency: payment.currency,
      qr: payment.qrString!,
      md5: payment.externalRef!,
      expiresAt: payment.expiresAt!.toISOString(),
      merchantName: this.merchantName,
      mode: this.gateway.mode,
    };
  }
}
