import { money, toMoney } from '../../common/money.js';
import { formatPhone } from '../../common/phone.js';
import { Prisma } from '../../generated/prisma/client.js';

export const ORDER_DETAIL_SELECT = {
  id: true,
  orderNo: true,
  channel: true,
  status: true,
  subtotal: true,
  total: true,
  currency: true,
  pickupCode: true,
  note: true,
  expiresAt: true,
  paidAt: true,
  readyAt: true,
  pickedUpAt: true,
  createdAt: true,
  updatedAt: true,
  customer: { select: { id: true, name: true, phone: true, userId: true } },
  createdBy: { select: { id: true, name: true } },
  pickedUpBy: { select: { id: true, name: true } },
  items: {
    orderBy: { productName: 'asc' },
    select: {
      id: true,
      variantId: true,
      productName: true,
      sku: true,
      size: true,
      color: true,
      quantity: true,
      unitPrice: true,
      lineTotal: true,
    },
  },
  payments: {
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      provider: true,
      status: true,
      amount: true,
      currency: true,
      cashReceived: true,
      expiresAt: true,
      paidAt: true,
      createdAt: true,
    },
  },
} as const satisfies Prisma.OrderSelect;

type OrderDetailRow = Prisma.OrderGetPayload<{ select: typeof ORDER_DETAIL_SELECT }>;

export function toOrderDetail(row: OrderDetailRow) {
  return {
    id: row.id,
    orderNo: row.orderNo,
    channel: row.channel,
    status: row.status,
    customer: row.customer
      ? {
          id: row.customer.id,
          name: row.customer.name,
          phone: row.customer.phone,
          phoneDisplay: formatPhone(row.customer.phone),
          online: row.customer.userId !== null,
        }
      : null,
    createdBy: row.createdBy,
    pickedUpBy: row.pickedUpBy,
    items: row.items.map((item) => ({
      ...item,
      unitPrice: money(item.unitPrice),
      lineTotal: money(item.lineTotal),
    })),
    itemCount: row.items.reduce((sum, item) => sum + item.quantity, 0),
    subtotal: money(row.subtotal),
    total: money(row.total),
    currency: row.currency,
    pickupCode: row.pickupCode,
    note: row.note,
    payments: row.payments.map((payment) => ({
      id: payment.id,
      provider: payment.provider,
      status: payment.status,
      amount: money(payment.amount),
      currency: payment.currency,
      cashReceived: toMoney(payment.cashReceived),
      /** Cash only: what the cashier gives back. */
      change: payment.cashReceived ? money(payment.cashReceived.minus(payment.amount)) : null,
      expiresAt: payment.expiresAt?.toISOString() ?? null,
      paidAt: payment.paidAt?.toISOString() ?? null,
    })),
    expiresAt: row.expiresAt?.toISOString() ?? null,
    paidAt: row.paidAt?.toISOString() ?? null,
    readyAt: row.readyAt?.toISOString() ?? null,
    pickedUpAt: row.pickedUpAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type OrderDetail = ReturnType<typeof toOrderDetail>;

export const ORDER_LIST_SELECT = {
  id: true,
  orderNo: true,
  channel: true,
  status: true,
  total: true,
  currency: true,
  paidAt: true,
  pickedUpAt: true,
  createdAt: true,
  customer: { select: { id: true, name: true, phone: true } },
  createdBy: { select: { id: true, name: true } },
  _count: { select: { items: true } },
  payments: { where: { status: 'PAID' }, select: { provider: true }, take: 1 },
} as const satisfies Prisma.OrderSelect;

type OrderListRow = Prisma.OrderGetPayload<{ select: typeof ORDER_LIST_SELECT }>;

export function toOrderListItem(row: OrderListRow) {
  return {
    id: row.id,
    orderNo: row.orderNo,
    channel: row.channel,
    status: row.status,
    total: money(row.total),
    currency: row.currency,
    paymentMethod: row.payments[0]?.provider ?? null,
    lines: row._count.items,
    customer: row.customer
      ? {
          id: row.customer.id,
          name: row.customer.name,
          phoneDisplay: formatPhone(row.customer.phone),
        }
      : null,
    createdBy: row.createdBy,
    paidAt: row.paidAt?.toISOString() ?? null,
    pickedUpAt: row.pickedUpAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Σ(quantity × unit price), exact decimal arithmetic (business rule 04). */
export function sumLines(lines: { quantity: number; unitPrice: Prisma.Decimal }[]): Prisma.Decimal {
  return lines.reduce(
    (sum, line) => sum.plus(line.unitPrice.times(line.quantity)),
    new Prisma.Decimal(0),
  );
}
