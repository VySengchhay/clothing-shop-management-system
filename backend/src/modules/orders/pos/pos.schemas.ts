import { z } from 'zod';
import { priceSchema } from '../../../common/money.js';
import { phoneSchema } from '../../../common/phone.js';

export const saleLineSchema = z.strictObject({
  variantId: z.uuid(),
  /** Rule 02: quantity > 0 */
  quantity: z.number().int().min(1).max(1000),
});

/**
 * One counter sale. Prices are NOT sent: the server reads them (rule 04).
 * Customer: none (anonymous walk-in), an existing one, or a new one created on the spot.
 */
export const createSaleSchema = z
  .strictObject({
    items: z.array(saleLineSchema).min(1).max(100),
    customerId: z.uuid().optional(),
    newCustomer: z
      .strictObject({ name: z.string().trim().min(1).max(100), phone: phoneSchema.optional() })
      .optional(),
    payment: z.strictObject({
      method: z.literal('CASH'),
      /** What the customer handed over; must cover the total. */
      cashReceived: priceSchema,
    }),
    note: z.string().trim().max(500).optional(),
  })
  .refine((value) => !(value.customerId && value.newCustomer), {
    message: 'Send customerId or newCustomer, not both',
    path: ['customerId'],
  });
export type CreateSale = z.infer<typeof createSaleSchema>;

/** Optional header against double sales when the cashier clicks twice or the network retries. */
export const idempotencyKeySchema = z
  .string()
  .trim()
  .regex(/^[\w-]{8,64}$/, 'use 8–64 letters, numbers, - or _')
  .optional();

export const scanQuerySchema = z.object({
  /** A barcode or SKU, exactly as scanned or typed. */
  code: z.string().trim().min(1).max(64),
});
