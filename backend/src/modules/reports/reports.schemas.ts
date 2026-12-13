import { z } from 'zod';

/** Report days are the shop's local days, "2026-12-01" … "2026-12-31" (both included). */
export const reportRangeSchema = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});
export type ReportRange = z.infer<typeof reportRangeSchema>;

export const topProductsQuerySchema = reportRangeSchema.extend({
  limit: z.coerce.number().int().min(1).max(50).default(10),
  sortBy: z.enum(['quantity', 'revenue']).default('quantity'),
});
export type TopProductsQuery = z.infer<typeof topProductsQuerySchema>;
