import { z } from 'zod';

/** Query string for list endpoints: ?page=1&limit=20 */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/**
 * Return this from a service for list endpoints. The response interceptor sends it as
 *   { "data": [...], "meta": { page, limit, total, totalPages } }
 */
export class Paginated<T> {
  readonly meta: PageMeta;

  constructor(
    readonly items: T[],
    total: number,
    query: PaginationQuery,
  ) {
    this.meta = {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    };
  }

  /** Prisma `skip` / `take` for this page. */
  static window(query: PaginationQuery): { skip: number; take: number } {
    return { skip: (query.page - 1) * query.limit, take: query.limit };
  }
}
