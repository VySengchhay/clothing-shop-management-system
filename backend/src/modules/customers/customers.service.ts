import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error.js';
import { Paginated } from '../../common/http/paginated.js';
import { money } from '../../common/money.js';
import { formatPhone, normalizePhone } from '../../common/phone.js';
import { Prisma } from '../../generated/prisma/client.js';
import { OrderStatus } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type {
  CreateCustomer,
  ListCustomersQuery,
  UpdateCustomer,
  UpdateMyCustomer,
} from './customers.schemas.js';

/** Orders that count as a real purchase (paid). */
export const PURCHASED: OrderStatus[] = [
  OrderStatus.PAID,
  OrderStatus.READY_FOR_PICKUP,
  OrderStatus.PICKED_UP,
];

const CUSTOMER_SELECT = {
  id: true,
  name: true,
  phone: true,
  email: true,
  note: true,
  userId: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { email: true, avatarUrl: true } },
} as const satisfies Prisma.CustomerSelect;

type CustomerRow = Prisma.CustomerGetPayload<{ select: typeof CUSTOMER_SELECT }>;

interface Stats {
  orderCount: number;
  totalSpent: string;
  lastOrderAt: string | null;
}

export interface CustomerResponse extends Stats {
  id: string;
  name: string;
  /** "+85512345678" — send this back when editing */
  phone: string | null;
  /** "012 345 678" — for display */
  phoneDisplay: string | null;
  email: string | null;
  note: string | null;
  type: 'ONLINE' | 'WALK_IN';
  avatarUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

const notFound = () =>
  new AppError('CUSTOMER_NOT_FOUND', 'Customer not found.', HttpStatus.NOT_FOUND);

const NO_STATS: Stats = { orderCount: 0, totalSpent: '0.00', lastOrderAt: null };

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListCustomersQuery): Promise<Paginated<CustomerResponse>> {
    const where = this.where(query);

    if (query.sort === 'top_spenders') {
      return this.listTopSpenders(query, where);
    }

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.customer.findMany({
        where,
        select: CUSTOMER_SELECT,
        orderBy: query.sort === 'name' ? [{ name: 'asc' }] : [{ createdAt: 'desc' }],
        ...Paginated.window(query),
      }),
      this.prisma.customer.count({ where }),
    ]);
    const stats = await this.stats(rows.map((row) => row.id));
    return new Paginated(
      rows.map((row) => this.toResponse(row, stats.get(row.id))),
      total,
      query,
    );
  }

  async get(id: string) {
    const row = await this.prisma.customer.findUnique({ where: { id }, select: CUSTOMER_SELECT });
    if (!row) throw notFound();
    const stats = await this.stats([id]);
    const recentOrders = await this.prisma.order.findMany({
      where: { customerId: id },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        orderNo: true,
        channel: true,
        status: true,
        total: true,
        createdAt: true,
      },
    });
    return {
      ...this.toResponse(row, stats.get(id)),
      recentOrders: recentOrders.map((order) => ({
        ...order,
        total: money(order.total),
        createdAt: order.createdAt.toISOString(),
      })),
    };
  }

  /** At the counter: "What's your phone number?" → the customer, or 404. */
  async lookupByPhone(phone: string): Promise<CustomerResponse> {
    const row = await this.prisma.customer.findUnique({
      where: { phone },
      select: CUSTOMER_SELECT,
    });
    if (!row) throw notFound();
    return this.toResponse(row, (await this.stats([row.id])).get(row.id));
  }

  async create(actorId: string, input: CreateCustomer): Promise<CustomerResponse> {
    const row = await this.prisma.customer
      .create({ data: input, select: CUSTOMER_SELECT })
      .catch(this.phoneTaken);
    await this.audit.record({
      userId: actorId,
      action: 'customer.create',
      entity: 'customer',
      entityId: row.id,
      after: { name: row.name, phone: row.phone },
    });
    return this.toResponse(row);
  }

  async update(actorId: string, id: string, input: UpdateCustomer): Promise<CustomerResponse> {
    const before = await this.prisma.customer.findUnique({
      where: { id },
      select: CUSTOMER_SELECT,
    });
    if (!before) throw notFound();
    const row = await this.prisma.customer
      .update({ where: { id }, data: input, select: CUSTOMER_SELECT })
      .catch(this.phoneTaken);
    await this.audit.record({
      userId: actorId,
      action: 'customer.update',
      entity: 'customer',
      entityId: id,
      before: { name: before.name, phone: before.phone, email: before.email },
      after: input,
    });
    return this.toResponse(row, (await this.stats([id])).get(id));
  }

  /** Only customers without orders: sales history must keep its customer. */
  async remove(actorId: string, id: string): Promise<void> {
    const row = await this.prisma.customer.findUnique({
      where: { id },
      select: { name: true, userId: true, _count: { select: { orders: true } } },
    });
    if (!row) throw notFound();
    if (row._count.orders > 0) {
      throw new AppError(
        'CUSTOMER_HAS_ORDERS',
        'This customer has orders, so it is kept for the sales history.',
        HttpStatus.CONFLICT,
      );
    }
    if (row.userId) {
      throw new AppError(
        'CUSTOMER_HAS_ACCOUNT',
        'This customer has an online account. Disable the user instead.',
        HttpStatus.CONFLICT,
      );
    }
    await this.prisma.customer.delete({ where: { id } });
    await this.audit.record({
      userId: actorId,
      action: 'customer.delete',
      entity: 'customer',
      entityId: id,
      before: { name: row.name },
    });
  }

  // ─── Online shoppers ──────────────────────────────────────

  /**
   * The customer record of a signed-in user, created on first use (first checkout, or when they
   * fill in their pickup phone). Safe to call twice at once.
   */
  async ensureForUser(userId: string, tx?: Prisma.TransactionClient) {
    const db = tx ?? this.prisma;
    const existing = await db.customer.findUnique({ where: { userId }, select: CUSTOMER_SELECT });
    if (existing) return existing;
    const user = await db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { name: true, email: true },
    });
    try {
      return await db.customer.create({
        data: { userId, name: user.name, email: user.email },
        select: CUSTOMER_SELECT,
      });
    } catch (error) {
      // Another request created it a moment ago (unique user_id): use that one.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' && !tx) {
        return db.customer.findUniqueOrThrow({ where: { userId }, select: CUSTOMER_SELECT });
      }
      throw error;
    }
  }

  async getMine(userId: string) {
    const row = await this.ensureForUser(userId);
    const { note: _note, ...rest } = this.toResponse(row, (await this.stats([row.id])).get(row.id));
    return rest; // the staff note is internal
  }

  /**
   * A shopper sets their name / pickup phone. A phone already used by another customer is refused
   * (it is not verified, so it must never give access to someone else's history).
   */
  async updateMine(userId: string, input: UpdateMyCustomer) {
    const row = await this.ensureForUser(userId);
    await this.prisma.customer
      .update({ where: { id: row.id }, data: input })
      .catch(this.phoneTaken);
    return this.getMine(userId);
  }

  // ─── Helpers ──────────────────────────────────────────────

  private where(query: ListCustomersQuery): Prisma.CustomerWhereInput {
    const and: Prisma.CustomerWhereInput[] = [];
    if (query.type === 'ONLINE') and.push({ userId: { not: null } });
    if (query.type === 'WALK_IN') and.push({ userId: null });
    if (query.search) {
      const or: Prisma.CustomerWhereInput[] = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
      ];
      // "012 345" → "+85512345"; partial numbers match too.
      const digits = query.search.replace(/\D/g, '');
      if (digits.length >= 3) {
        const full = normalizePhone(query.search);
        const local = digits.startsWith('0') ? `+855${digits.slice(1)}` : digits;
        or.push({ phone: { contains: full ?? local } });
      }
      and.push({ OR: or });
    }
    return { AND: and };
  }

  /** Order count, total spent and last purchase, for many customers in one query. */
  private async stats(ids: string[]): Promise<Map<string, Stats>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.order.groupBy({
      by: ['customerId'],
      where: { customerId: { in: ids }, status: { in: PURCHASED } },
      _count: { _all: true },
      _sum: { total: true },
      _max: { createdAt: true },
    });
    return new Map(
      rows.map((row) => [
        row.customerId!,
        {
          orderCount: row._count._all,
          totalSpent: money(row._sum.total ?? new Prisma.Decimal(0)),
          lastOrderAt: row._max.createdAt?.toISOString() ?? null,
        },
      ]),
    );
  }

  /** Customers who bought something, biggest total first (customers without purchases are left out). */
  private async listTopSpenders(query: ListCustomersQuery, where: Prisma.CustomerWhereInput) {
    const purchased: Prisma.OrderWhereInput = { status: { in: PURCHASED }, customer: where };
    const everyone = await this.prisma.order.groupBy({
      by: ['customerId'],
      where: purchased,
      _sum: { total: true },
    });
    const ranked = await this.prisma.order.groupBy({
      by: ['customerId'],
      where: purchased,
      _sum: { total: true },
      orderBy: [{ _sum: { total: 'desc' } }, { customerId: 'asc' }],
      ...Paginated.window(query),
    });
    const pageIds = ranked.map((row) => row.customerId!);
    const rows = await this.prisma.customer.findMany({
      where: { id: { in: pageIds } },
      select: CUSTOMER_SELECT,
    });
    const stats = await this.stats(pageIds);
    const byId = new Map(rows.map((row) => [row.id, row]));
    return new Paginated(
      pageIds.map((id) => this.toResponse(byId.get(id)!, stats.get(id))),
      everyone.length,
      query,
    );
  }

  private toResponse(row: CustomerRow, stats: Stats = NO_STATS): CustomerResponse {
    return {
      id: row.id,
      name: row.name,
      phone: row.phone,
      phoneDisplay: formatPhone(row.phone),
      email: row.email ?? row.user?.email ?? null,
      note: row.note,
      type: row.userId ? 'ONLINE' : 'WALK_IN',
      avatarUrl: row.user?.avatarUrl ?? null,
      ...stats,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private readonly phoneTaken = (error: unknown): never => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError(
        'PHONE_IN_USE',
        'Another customer already uses this phone number.',
        HttpStatus.CONFLICT,
      );
    }
    throw error;
  };
}
