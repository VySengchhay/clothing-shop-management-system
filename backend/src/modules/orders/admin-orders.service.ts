import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error.js';
import { Paginated } from '../../common/http/paginated.js';
import { normalizePhone } from '../../common/phone.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import {
  ORDER_DETAIL_SELECT,
  ORDER_LIST_SELECT,
  toOrderDetail,
  toOrderListItem,
} from './order-mappers.js';
import type { AdminOrdersQuery } from './orders.schemas.js';

export const orderNotFound = () =>
  new AppError('ORDER_NOT_FOUND', 'Order not found.', HttpStatus.NOT_FOUND);

@Injectable()
export class AdminOrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: AdminOrdersQuery) {
    const and: Prisma.OrderWhereInput[] = [];
    if (query.channel) and.push({ channel: query.channel });
    if (query.status) and.push({ status: query.status });
    if (query.from || query.to) and.push({ createdAt: { gte: query.from, lte: query.to } });
    if (query.customerId) and.push({ customerId: query.customerId });
    if (query.search) {
      const phone = normalizePhone(query.search);
      and.push({
        OR: [
          { orderNo: { contains: query.search, mode: 'insensitive' } },
          { pickupCode: query.search.toUpperCase() },
          { customer: { name: { contains: query.search, mode: 'insensitive' } } },
          ...(phone ? [{ customer: { phone } }] : []),
        ],
      });
    }
    const where: Prisma.OrderWhereInput = { AND: and };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        select: ORDER_LIST_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...Paginated.window(query),
      }),
      this.prisma.order.count({ where }),
    ]);
    return new Paginated(rows.map(toOrderListItem), total, query);
  }

  async get(id: string) {
    const row = await this.prisma.order.findUnique({ where: { id }, select: ORDER_DETAIL_SELECT });
    if (!row) throw orderNotFound();
    return toOrderDetail(row);
  }
}
