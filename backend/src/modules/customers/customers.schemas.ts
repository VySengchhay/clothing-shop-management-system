import { z } from 'zod';
import { paginationQuerySchema } from '../../common/http/paginated.js';
import { phoneSchema } from '../../common/phone.js';

export const customerIdParam = z.uuid();

const email = z
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());

/** Walk-in customers may give only a name; contact details are optional (system analysis). */
export const createCustomerSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  phone: phoneSchema.optional(),
  email: email.optional(),
  note: z.string().trim().max(500).optional(),
});
export type CreateCustomer = z.infer<typeof createCustomerSchema>;

export const updateCustomerSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100),
    /** null removes the phone number */
    phone: phoneSchema.nullable(),
    email: email.nullable(),
    note: z.string().trim().max(500).nullable(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Send at least one field to change');
export type UpdateCustomer = z.infer<typeof updateCustomerSchema>;

export const listCustomersQuerySchema = paginationQuerySchema.extend({
  /** Name, email, or phone in any format ("012 345", "+85512…"). */
  search: z.string().trim().min(1).max(100).optional(),
  /** ONLINE: has a store account; WALK_IN: created at the counter. */
  type: z.enum(['ONLINE', 'WALK_IN']).optional(),
  sort: z.enum(['newest', 'name', 'top_spenders']).default('newest'),
});
export type ListCustomersQuery = z.infer<typeof listCustomersQuerySchema>;

export const lookupQuerySchema = z.object({ phone: phoneSchema });

/** What a signed-in shopper can change about themselves (name and pickup phone). */
export const updateMyCustomerSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100),
    phone: phoneSchema.nullable(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Send name and/or phone');
export type UpdateMyCustomer = z.infer<typeof updateMyCustomerSchema>;
