import { z } from 'zod';
import { dateParam } from '../../common/http/date-param.js';
import { paginationQuerySchema } from '../../common/http/paginated.js';

export const auditLogQuerySchema = paginationQuerySchema.extend({
  /** e.g. "order", "product", "user". */
  entity: z.string().trim().min(1).max(40).optional(),
  entityId: z.string().trim().min(1).max(64).optional(),
  userId: z.uuid().optional(),
  /** Exact ("order.pickup") or a prefix ending in * ("order.*"). */
  action: z.string().trim().min(1).max(61).optional(),
  from: dateParam.optional(),
  to: dateParam.optional(),
});
export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;
