import { z } from 'zod';
import { paginationQuerySchema } from '../../../common/http/paginated.js';
import { phoneSchema } from '../../../common/phone.js';

/**
 * Checkout buys the whole cart. Pickup only, so no address: just a phone the shop can call.
 * `phone` is needed the first time (then remembered on the customer).
 */
export const checkoutSchema = z.strictObject({
  phone: phoneSchema.optional(),
  note: z.string().trim().max(500).optional(),
});
export type Checkout = z.infer<typeof checkoutSchema>;

export const myOrdersQuerySchema = paginationQuerySchema.extend({
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
export type MyOrdersQuery = z.infer<typeof myOrdersQuerySchema>;
