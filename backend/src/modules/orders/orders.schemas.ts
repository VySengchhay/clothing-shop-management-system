import { z } from 'zod';
import { dateParam } from '../../common/http/date-param.js';
import { paginationQuerySchema } from '../../common/http/paginated.js';
import { OrderChannel, OrderStatus } from '../../generated/prisma/enums.js';
import { OrderIssue } from './order-issues.js';

export const orderIdParam = z.uuid();

export const adminOrdersQuerySchema = paginationQuerySchema.extend({
  channel: z.enum(OrderChannel).optional(),
  status: z.enum(OrderStatus).optional(),
  customerId: z.uuid().optional(),
  /** Order number, pickup code, customer name or phone. */
  search: z.string().trim().min(1).max(100).optional(),
  from: dateParam.optional(),
  to: dateParam.optional(),
  /** ANY = every order with an issue; or one kind of issue. */
  issue: z.enum(['ANY', ...Object.values(OrderIssue)]).optional(),
  /** Paid online orders not picked up within PICKUP_OVERDUE_DAYS. */
  overdue: z.stringbool().optional(),
});
export type AdminOrdersQuery = z.infer<typeof adminOrdersQuerySchema>;

/** Pickup codes are typed by staff: case, spaces and dashes do not matter ("abc-234" = "ABC234"). */
export const pickupCodeSchema = z
  .string()
  .transform((value) => value.toUpperCase().replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^[A-Z0-9]{4,12}$/, 'Pickup code is 6 letters/digits.'));

export const pickupSchema = z.object({ code: pickupCodeSchema });
export type Pickup = z.infer<typeof pickupSchema>;

export const resolveIssueSchema = z.object({
  /** What was done, e.g. "Refunded $25.00 by Bakong to the customer on 14 Dec". */
  note: z.string().trim().min(3).max(500),
});
export type ResolveIssue = z.infer<typeof resolveIssueSchema>;
