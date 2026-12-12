/** What Bakong tells us about a KHQR payment (fields of check_transaction_by_md5). */
export interface BakongTransaction {
  hash: string;
  fromAccountId: string;
  toAccountId: string;
  currency: string;
  amount: number;
  description?: string | null;
  createdDateMs?: number;
  acknowledgedDateMs?: number;
}

export type BakongCheckResult =
  | { status: 'PAID'; transaction: BakongTransaction }
  | { status: 'NOT_PAID' }
  /** Bakong could not answer (network, token, outage): try again later, change nothing. */
  | { status: 'UNKNOWN'; reason: string };

/** Live Bakong or the mock: same contract, so the payment flow is identical in both modes. */
export interface BakongGateway {
  readonly mode: 'mock' | 'live';
  checkByMd5(md5: string): Promise<BakongCheckResult>;
}

export const BAKONG_GATEWAY = Symbol('BAKONG_GATEWAY');
