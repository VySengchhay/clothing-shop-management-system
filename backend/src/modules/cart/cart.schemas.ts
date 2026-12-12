import { z } from 'zod';

export const MAX_CART_LINES = 50;
export const MAX_LINE_QUANTITY = 20;

export const variantIdParam = z.uuid();

/** Set the quantity of one size/color in the cart; 0 removes it. */
export const setQuantitySchema = z.strictObject({
  quantity: z.number().int().min(0).max(MAX_LINE_QUANTITY),
});

/**
 * After login, the frontend sends the cart it kept in the browser (guest cart).
 * Quantities are ADDED to what the account's cart already has (capped per line).
 */
export const mergeCartSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        variantId: z.uuid(),
        quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
      }),
    )
    .max(MAX_CART_LINES),
});
export type MergeCart = z.infer<typeof mergeCartSchema>;
