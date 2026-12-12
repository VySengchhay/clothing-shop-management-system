import { createHash } from 'node:crypto';

/**
 * KHQR (Cambodia's EMVCo QR standard) for one payment to a Bakong account, in USD, with an amount
 * and an expiry time ("dynamic" QR). Every bank app in Cambodia can scan it.
 *
 * This mirrors the official NBC SDK (npm "bakong-khqr", individual account) field by field; the
 * unit tests compare our output with strings produced by that SDK. We don't ship the SDK itself
 * because it depends on an old, vulnerable axios version.
 *
 * Layout: each field is TAG(2) + LENGTH(2) + VALUE, ending with tag 63 = CRC-16/CCITT-FALSE.
 */

export interface KhqrInput {
  /** e.g. "yourname@aclb" */
  bakongAccountId: string;
  merchantName: string;
  merchantCity: string;
  /** USD, at most 2 decimals, > 0 */
  amount: string;
  /** Our order number: shown in the customer's banking app and in the shop's statement. */
  billNumber: string;
  storeLabel?: string;
  terminalLabel?: string;
  createdAt: Date;
  expiresAt: Date;
}

export interface Khqr {
  qr: string;
  /** Bakong looks transactions up by the MD5 of the QR string. */
  md5: string;
}

const LIMITS = {
  bakongAccountId: 32,
  merchantName: 25,
  merchantCity: 15,
  billNumber: 25,
  storeLabel: 25,
  terminalLabel: 25,
  amount: 13,
} as const;

const USD = '840';
const MERCHANT_CATEGORY_CODE = '5999'; // miscellaneous retail
const DYNAMIC_QR = '12';

function field(tag: string, value: string): string {
  return `${tag}${String(value.length).padStart(2, '0')}${value}`;
}

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF), as used by EMVCo QR codes. */
export function crc16(text: string): string {
  let crc = 0xffff;
  for (const byte of Buffer.from(text, 'utf8')) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** "7.00" → "7", "20.5" → "20.50", "0.01" → "0.01" (same as the official SDK). */
function formatAmount(amount: string): string {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0 || !/^\d+(\.\d{1,2})?$/.test(amount)) {
    throw new Error(`KHQR: invalid USD amount "${amount}"`);
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function checkLength(name: keyof typeof LIMITS, value: string | undefined): void {
  if (value !== undefined && (value.length === 0 || value.length > LIMITS[name])) {
    throw new Error(`KHQR: ${name} must be 1–${LIMITS[name]} characters`);
  }
}

export function generateKhqr(input: KhqrInput): Khqr {
  const amount = formatAmount(input.amount);
  checkLength('bakongAccountId', input.bakongAccountId);
  checkLength('merchantName', input.merchantName);
  checkLength('merchantCity', input.merchantCity);
  checkLength('billNumber', input.billNumber);
  checkLength('storeLabel', input.storeLabel);
  checkLength('terminalLabel', input.terminalLabel);
  checkLength('amount', amount);
  if (input.expiresAt <= input.createdAt) {
    throw new Error('KHQR: expiresAt must be after createdAt');
  }

  const additional =
    field('01', input.billNumber) +
    (input.storeLabel ? field('03', input.storeLabel) : '') +
    (input.terminalLabel ? field('07', input.terminalLabel) : '');

  const timestamps =
    field('00', String(input.createdAt.getTime())) + field('01', String(input.expiresAt.getTime()));

  const withoutCrc =
    field('00', '01') + // payload format
    field('01', DYNAMIC_QR) + // one-time QR with an amount
    field('29', field('00', input.bakongAccountId)) + // individual Bakong account
    field('52', MERCHANT_CATEGORY_CODE) +
    field('53', USD) +
    field('54', amount) +
    field('58', 'KH') +
    field('59', input.merchantName) +
    field('60', input.merchantCity) +
    field('62', additional) +
    field('99', timestamps) +
    '6304';

  const qr = withoutCrc + crc16(withoutCrc);
  return { qr, md5: createHash('md5').update(qr, 'utf8').digest('hex') };
}
