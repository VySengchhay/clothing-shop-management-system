/** Order issues staff must handle by hand (shown on the admin order page). */
export const OrderIssue = {
  /** Paid after the hold ended, and the item was sold meanwhile → refund the customer. */
  PAID_BUT_OUT_OF_STOCK: 'PAID_BUT_OUT_OF_STOCK',
  /** Bakong reports a different amount, currency or receiving account than the order. */
  PAYMENT_MISMATCH: 'PAYMENT_MISMATCH',
} as const;

export type OrderIssue = (typeof OrderIssue)[keyof typeof OrderIssue];
