import { z } from 'zod';
import { dateParam } from '../../common/http/date-param.js';
import { paginationQuerySchema } from '../../common/http/paginated.js';
import { OrderChannel, OrderStatus } from '../../generated/prisma/enums.js';

export const orderIdParam = z.uuid();

export const adminOrdersQuerySchema = paginationQuerySchema.extend({
  channel: z.enum(OrderChannel).optional(),
  status: z.enum(OrderStatus).optional(),
  customerId: z.uuid().optional(),
  /** Order number, pickup code, customer name or phone. */
  search: z.string().trim().min(1).max(100).optional(),
  from: dateParam.optional(),
  to: dateParam.optional(),
});
export type AdminOrdersQuery = z.infer<typeof adminOrdersQuerySchema>;
