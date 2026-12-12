import { z } from 'zod';

/**
 * Normalizes a phone number to international format (E.164) so "012 345 678", "012-345-678",
 * "+855 12 345 678" and "85512345678" are all stored as "+85512345678" and found by one search.
 *
 * Cambodian numbers: a leading 0 plus 8–9 digits (012 345 678, 096 123 4567).
 * Other countries must be written with "+" and their country code.
 * Returns null when the input cannot be a valid number.
 */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  const plus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;

  let e164: string;
  if (plus) {
    e164 = `+${digits}`;
  } else if (digits.startsWith('855')) {
    e164 = `+${digits}`;
  } else if (digits.startsWith('0')) {
    e164 = `+855${digits.slice(1)}`;
  } else {
    // "12345678": a Cambodian number typed without the leading 0
    e164 = `+855${digits}`;
  }

  if (e164.startsWith('+855')) {
    const national = e164.slice(4);
    // Cambodian numbers never start with 0 after the country code, and have 8–9 digits.
    return /^[1-9]\d{7,8}$/.test(national) ? e164 : null;
  }
  return /^\+[1-9]\d{6,14}$/.test(e164) ? e164 : null;
}

/** "+85512345678" → "012 345 678" for receipts and screens; other countries unchanged. */
export function formatPhone(e164: string | null): string | null {
  if (!e164) return null;
  if (!e164.startsWith('+855')) return e164;
  const national = `0${e164.slice(4)}`; // 012345678 → 012 345 678, 0961234567 → 096 123 4567
  return `${national.slice(0, 3)} ${national.slice(3, 6)} ${national.slice(6)}`;
}

export const phoneSchema = z
  .string()
  .max(30)
  .transform((value, ctx) => {
    const phone = normalizePhone(value);
    if (!phone) {
      ctx.addIssue({ code: 'custom', message: 'not a valid phone number (e.g. 012 345 678)' });
      return z.NEVER;
    }
    return phone;
  });
