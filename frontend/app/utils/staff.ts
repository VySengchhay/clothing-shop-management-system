import type { AdminOrderListItem, OrderIssue, OrderStatus } from '~/types/api';

/** How staff read an order's status (shorter than the shopper's words). */
export function staffStatus(
  order: Pick<AdminOrderListItem, 'status' | 'channel' | 'pickupOverdue'>,
): {
  label: string;
  tone: 'todo' | 'ready' | 'done' | 'off' | 'alert';
} {
  if (order.pickupOverdue) return { label: 'Not collected', tone: 'alert' };
  const map: Record<OrderStatus, { label: string; tone: 'todo' | 'ready' | 'done' | 'off' }> = {
    PENDING_PAYMENT: { label: 'Waiting for payment', tone: 'off' },
    PAID: { label: 'To prepare', tone: 'todo' },
    READY_FOR_PICKUP: { label: 'Ready for pickup', tone: 'ready' },
    PICKED_UP: { label: order.channel === 'POS' ? 'Counter sale' : 'Picked up', tone: 'done' },
    EXPIRED: { label: 'Expired', tone: 'off' },
    CANCELLED: { label: 'Cancelled', tone: 'off' },
  };
  return map[order.status];
}

export const ISSUE_LABEL: Record<OrderIssue, { title: string; todo: string }> = {
  PAID_BUT_OUT_OF_STOCK: {
    title: 'Paid after the item sold out',
    todo: 'The customer paid after the 15 minutes, and the item was sold meanwhile. Refund the customer, then mark it resolved with a note.',
  },
  PAYMENT_MISMATCH: {
    title: 'Payment does not match',
    todo: 'Bakong reports a different amount or account. Check the bank app, refund or ask for the rest, then mark it resolved with a note.',
  },
};

/** Timeline lines from the audit log. */
export function historyLabel(action: string, after: Record<string, unknown> | null): string {
  const labels: Record<string, string> = {
    'order.checkout': 'Checked out online',
    'order.paid': 'Paid with Bakong',
    'order.pos_sale': 'Sold at the counter',
    'order.ready': 'Marked ready for pickup',
    'order.pickup': 'Handed over',
    'order.cancel': 'Cancelled by the customer',
    'order.expired': 'Expired (not paid in time)',
    'order.issue_resolved': `Issue resolved${after?.note ? `: “${String(after.note)}”` : ''}`,
    'payment.mismatch': 'Payment did not match the order',
    'payment.paid_out_of_stock': 'Paid after the item sold out',
  };
  return labels[action] ?? action;
}
