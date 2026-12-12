import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';

export const MAX_PRICE = 100_000;

/**
 * A price in USD from the client: 12, 12.5, "12.50". Must be > 0 (business rule 01),
 * at most 2 decimals. Returns a string so no floating-point rounding ever happens.
 */
export const priceSchema = z
  .union([z.number(), z.string().trim()])
  .transform((value) => String(value))
  .pipe(
    z
      .string()
      .regex(/^\d+(\.\d{1,2})?$/, 'must be a positive amount with at most 2 decimals')
      .refine((value) => Number(value) > 0, 'must be greater than 0')
      .refine((value) => Number(value) <= MAX_PRICE, `must be at most ${MAX_PRICE}`),
  );

export function toDecimal(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

/** Money is always sent as a string with exactly 2 decimals: "12.50". */
export function toMoney(value: Prisma.Decimal | null | undefined): string | null {
  return value == null ? null : value.toFixed(2);
}

/** Same, for values that are never null. */
export function money(value: Prisma.Decimal): string {
  return value.toFixed(2);
}
