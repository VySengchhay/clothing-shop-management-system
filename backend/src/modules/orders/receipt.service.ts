import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppError } from '../../common/errors/app-error.js';
import type { Env } from '../../config/env.schema.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { OrderStatus, PaymentStatus } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { orderNotFound } from './admin-orders.service.js';
import { ORDER_DETAIL_SELECT, toOrderDetail } from './order-mappers.js';

/** Orders that were paid and not refunded-as-expired: these have a receipt. */
const SOLD: OrderStatus[] = [OrderStatus.PAID, OrderStatus.READY_FOR_PICKUP, OrderStatus.PICKED_UP];

const PAYMENT_LABEL = { CASH: 'Cash', BAKONG: 'Bakong KHQR' } as const;

/**
 * Everything a receipt shows, ready to print (80 mm printer page or PDF in the frontend).
 * Times are given as ISO and as the shop's local time, so the printout matches the wall clock.
 */
@Injectable()
export class ReceiptService {
  private readonly localTime: Intl.DateTimeFormat;
  private readonly shop: { name: string; address: string | null; phone: string | null };
  private readonly footer: string;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService<Env, true>,
  ) {
    this.localTime = new Intl.DateTimeFormat('en-GB', {
      timeZone: config.get('SHOP_TIMEZONE', { infer: true }),
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    this.shop = {
      name: config.get('SHOP_NAME', { infer: true }),
      address: config.get('SHOP_ADDRESS', { infer: true }) ?? null,
      phone: config.get('SHOP_PHONE', { infer: true }) ?? null,
    };
    this.footer = config.get('RECEIPT_FOOTER', { infer: true });
  }

  /** Staff: any order (reprint at the counter). */
  async forStaff(orderId: string) {
    return this.build({ id: orderId });
  }

  /** Shopper: only their own orders; the cashier's name is left out. */
  async forCustomer(userId: string, orderId: string) {
    const { cashier: _cashier, ...receipt } = await this.build({
      id: orderId,
      customer: { userId },
    });
    return receipt;
  }

  private async build(where: Prisma.OrderWhereInput) {
    const row = await this.prisma.order.findFirst({ where, select: ORDER_DETAIL_SELECT });
    if (!row) throw orderNotFound();
    if (!row.paidAt || !SOLD.includes(row.status)) {
      throw new AppError(
        'ORDER_NOT_PAID',
        'A receipt is available once the order is paid.',
        HttpStatus.CONFLICT,
        { status: row.status },
      );
    }

    const order = toOrderDetail(row);
    const payment = order.payments.find((p) => p.status === PaymentStatus.PAID) ?? null;
    return {
      shop: this.shop,
      orderId: order.id,
      orderNo: order.orderNo,
      channel: order.channel,
      status: order.status,
      paidAt: order.paidAt,
      paidAtLocal: this.local(row.paidAt),
      cashier: order.createdBy?.name ?? null,
      customer: order.customer
        ? { name: order.customer.name, phoneDisplay: order.customer.phoneDisplay }
        : null,
      items: order.items.map((item) => ({
        name: item.productName,
        variant: `${item.size} / ${item.color}`,
        sku: item.sku,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        listPrice: item.listPrice,
        lineTotal: item.lineTotal,
      })),
      itemCount: order.itemCount,
      savings: order.savings,
      subtotal: order.subtotal,
      total: order.total,
      currency: order.currency,
      payment: payment
        ? {
            method: payment.provider,
            label: PAYMENT_LABEL[payment.provider],
            amount: payment.amount,
            cashReceived: payment.cashReceived,
            change: payment.change,
          }
        : null,
      pickupCode: order.pickupCode,
      pickedUpAt: order.pickedUpAt,
      pickedUpAtLocal: row.pickedUpAt ? this.local(row.pickedUpAt) : null,
      footer: this.footer,
    };
  }

  /** "13 Dec 2026, 14:05" in the shop's time zone. */
  private local(at: Date): string {
    return this.localTime.format(at);
  }
}
