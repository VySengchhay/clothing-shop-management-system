import type { OrderStatus } from '~/types/api';

/** How a shopper reads each order status. */
export const ORDER_STATUS: Record<
  OrderStatus,
  { label: string; tone: 'wait' | 'ok' | 'done' | 'off' }
> = {
  PENDING_PAYMENT: { label: 'Waiting for payment', tone: 'wait' },
  PAID: { label: 'Paid, we are preparing it', tone: 'ok' },
  READY_FOR_PICKUP: { label: 'Ready for pickup', tone: 'ok' },
  PICKED_UP: { label: 'Picked up', tone: 'done' },
  EXPIRED: { label: 'Not paid in time', tone: 'off' },
  CANCELLED: { label: 'Cancelled', tone: 'off' },
};

/** Paid and waiting at the shop: show the pickup code. */
export const isWaitingAtShop = (status: OrderStatus) =>
  status === 'PAID' || status === 'READY_FOR_PICKUP';

/** "K7MQ2P" → "K7M Q2P": easier to read out at the counter. */
export const spacedCode = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;
