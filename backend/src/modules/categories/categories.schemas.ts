import { z } from 'zod';
import { slugSchema } from '../../common/slug.js';

export const categoryIdParam = z.uuid();

export const createCategorySchema = z.strictObject({
  name: z.string().trim().min(1).max(50),
  /** Optional: generated from the name when missing. */
  slug: slugSchema.max(60).optional(),
  description: z.string().trim().max(500).optional(),
  /** Only two levels: a sub-category's parent must be a top-level category. */
  parentId: z.uuid().nullable().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});
export type CreateCategory = z.infer<typeof createCategorySchema>;

export const updateCategorySchema = createCategorySchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Send at least one field to change');
export type UpdateCategory = z.infer<typeof updateCategorySchema>;
