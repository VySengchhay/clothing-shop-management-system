import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppError } from '../../common/errors/app-error.js';
import { money } from '../../common/money.js';
import type { Env } from '../../config/env.schema.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import type { ReportRange, TopProductsQuery } from './reports.schemas.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAYS = 366;
const DEFAULT_DAYS = 30;

/**
 * A sale counts on the local day it was paid, if the order was not given back as expired
 * (an order flagged PAID_BUT_OUT_OF_STOCK is a refund, not a sale).
 */
const SOLD = Prisma.sql`o.status IN ('PAID', 'READY_FOR_PICKUP', 'PICKED_UP') AND o.paid_at IS NOT NULL`;

interface Range {
  from: string;
  to: string;
  days: number;
}

/** Numbers for the admin dashboard. All money is exact (Decimal), sent as "12.50". */
@Injectable()
export class ReportsService {
  private readonly timeZone: string;
  private readonly today: Intl.DateTimeFormat;

  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: InventoryService,
    config: ConfigService<Env, true>,
  ) {
    this.timeZone = config.get('SHOP_TIMEZONE', { infer: true });
    this.today = new Intl.DateTimeFormat('en-CA', {
      timeZone: this.timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  }

  /**
   * Revenue, orders and items per local day (with the counter / online split),
   * and totals by channel and payment method.
   */
  async sales(query: ReportRange) {
    const range = this.range(query);
    const inRange = this.paidIn(range);

    const [daily, byChannel, byMethod] = await this.prisma.$transaction([
      this.prisma.$queryRaw<
        {
          day: string;
          orders: bigint;
          items: bigint;
          revenue: Prisma.Decimal;
          pos: Prisma.Decimal;
          online: Prisma.Decimal;
        }[]
      >`
        SELECT d::date::text                          AS day,
               count(o.id)                            AS orders,
               coalesce(sum(i.quantity), 0)::bigint   AS items,
               coalesce(sum(o.total), 0)              AS revenue,
               coalesce(sum(o.total) FILTER (WHERE o.channel = 'POS'), 0)    AS pos,
               coalesce(sum(o.total) FILTER (WHERE o.channel = 'ONLINE'), 0) AS online
          FROM generate_series(${range.from}::date, ${range.to}::date, interval '1 day') d
          LEFT JOIN orders o
                 ON ${SOLD} AND ${inRange}
                AND (o.paid_at AT TIME ZONE ${this.timeZone})::date = d::date
          LEFT JOIN LATERAL (SELECT sum(quantity) AS quantity FROM order_items WHERE order_id = o.id) i
                 ON true
         GROUP BY d
         ORDER BY d`,
      this.prisma.$queryRaw<{ channel: string; orders: bigint; revenue: Prisma.Decimal }[]>`
        SELECT o.channel::text AS channel, count(*) AS orders, sum(o.total) AS revenue
          FROM orders o
         WHERE ${SOLD} AND ${inRange}
         GROUP BY o.channel`,
      this.prisma.$queryRaw<{ method: string; orders: bigint; revenue: Prisma.Decimal }[]>`
        SELECT p.provider::text AS method, count(DISTINCT o.id) AS orders, sum(p.amount) AS revenue
          FROM orders o
          JOIN payments p ON p.order_id = o.id AND p.status = 'PAID'
         WHERE ${SOLD} AND ${inRange}
         GROUP BY p.provider`,
    ]);

    const zero = new Prisma.Decimal(0);
    const revenue = daily.reduce((sum, d) => sum.plus(d.revenue), zero);
    const orders = daily.reduce((sum, d) => sum + Number(d.orders), 0);
    const items = daily.reduce((sum, d) => sum + Number(d.items), 0);
    const group = <K extends string>(
      keys: K[],
      rows: { key: string; orders: bigint; revenue: Prisma.Decimal }[],
    ) =>
      Object.fromEntries(
        keys.map((key) => {
          const row = rows.find((r) => r.key === key);
          return [key, { orders: Number(row?.orders ?? 0), revenue: money(row?.revenue ?? zero) }];
        }),
      ) as Record<K, { orders: number; revenue: string }>;

    return {
      from: range.from,
      to: range.to,
      timeZone: this.timeZone,
      currency: 'USD',
      totals: {
        orders,
        items,
        revenue: money(revenue),
        averageOrder: money(orders ? revenue.dividedBy(orders).toDecimalPlaces(2) : zero),
      },
      byChannel: group(
        ['POS', 'ONLINE'],
        byChannel.map((r) => ({ key: r.channel, ...r })),
      ),
      byPaymentMethod: group(
        ['CASH', 'BAKONG'],
        byMethod.map((r) => ({ key: r.method, ...r })),
      ),
      days: daily.map((d) => ({
        day: d.day,
        orders: Number(d.orders),
        items: Number(d.items),
        revenue: money(d.revenue),
        byChannel: { POS: money(d.pos), ONLINE: money(d.online) },
      })),
    };
  }

  /** Best sellers in the range: units and revenue per product (all sizes/colors together). */
  async topProducts(query: TopProductsQuery) {
    const range = this.range(query);
    const orderBy =
      query.sortBy === 'revenue'
        ? Prisma.sql`revenue DESC, quantity DESC`
        : Prisma.sql`quantity DESC, revenue DESC`;
    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        name: string;
        slug: string;
        category: string;
        quantity: bigint;
        revenue: Prisma.Decimal;
        orders: bigint;
      }[]
    >`
      SELECT p.id, p.name, p.slug, c.name AS category,
             sum(i.quantity)::bigint    AS quantity,
             sum(i.line_total)          AS revenue,
             count(DISTINCT o.id)       AS orders
        FROM order_items i
        JOIN orders o           ON o.id = i.order_id
        JOIN product_variants v ON v.id = i.variant_id
        JOIN products p         ON p.id = v.product_id
        JOIN categories c       ON c.id = p.category_id
       WHERE ${SOLD} AND ${this.paidIn(range)}
       GROUP BY p.id, c.name
       ORDER BY ${orderBy}, p.name
       LIMIT ${query.limit}`;

    return {
      from: range.from,
      to: range.to,
      sortBy: query.sortBy,
      products: rows.map((row, index) => ({
        rank: index + 1,
        productId: row.id,
        name: row.name,
        slug: row.slug,
        category: row.category,
        quantity: Number(row.quantity),
        revenue: money(row.revenue),
        orders: Number(row.orders),
      })),
    };
  }

  /** Stock right now: overall numbers and per category. */
  async inventory() {
    const [summary, categories] = await Promise.all([
      this.stock.summary(),
      this.prisma.$queryRaw<
        {
          id: string;
          name: string;
          products: bigint;
          variants: bigint;
          units: bigint;
          out_of_stock: bigint;
          low_stock: bigint;
          retail_value: Prisma.Decimal;
        }[]
      >`
        SELECT c.id, c.name,
               count(DISTINCT p.id)                                              AS products,
               count(v.id)                                                       AS variants,
               coalesce(sum(v.stock_quantity), 0)::bigint                        AS units,
               count(v.id) FILTER (WHERE v.stock_quantity = 0)                   AS out_of_stock,
               count(v.id) FILTER (WHERE v.stock_quantity <= v.low_stock_threshold) AS low_stock,
               coalesce(sum(v.stock_quantity * coalesce(v.price, p.base_price)), 0) AS retail_value
          FROM categories c
          LEFT JOIN products p         ON p.category_id = c.id AND p.deleted_at IS NULL
          LEFT JOIN product_variants v ON v.product_id = p.id AND v.is_active
         GROUP BY c.id
         ORDER BY retail_value DESC, c.name`,
    ]);
    return {
      ...summary,
      categories: categories.map((row) => ({
        categoryId: row.id,
        name: row.name,
        products: Number(row.products),
        variants: Number(row.variants),
        units: Number(row.units),
        outOfStock: Number(row.out_of_stock),
        lowStock: Number(row.low_stock),
        retailValue: money(row.retail_value),
      })),
    };
  }

  /** Paid between the start of `from` and the end of `to`, in the shop's local time. */
  private paidIn(range: Range): Prisma.Sql {
    return Prisma.sql`o.paid_at >= (${range.from}::date)::timestamp AT TIME ZONE ${this.timeZone}
                  AND o.paid_at <  (${range.to}::date + 1)::timestamp AT TIME ZONE ${this.timeZone}`;
  }

  /** Default: the last 30 days up to today. At most one year. */
  private range(query: ReportRange): Range {
    const to = query.to ?? this.today.format(new Date());
    const from = query.from ?? addDays(to, -(DEFAULT_DAYS - 1));
    const days = Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;
    if (days < 1) {
      throw new AppError(
        'INVALID_RANGE',
        '"from" must be on or before "to".',
        HttpStatus.BAD_REQUEST,
      );
    }
    if (days > MAX_DAYS) {
      throw new AppError(
        'INVALID_RANGE',
        `A report covers at most ${MAX_DAYS} days.`,
        HttpStatus.BAD_REQUEST,
      );
    }
    return { from, to, days };
  }
}

/** "2026-12-13" + n days (calendar arithmetic, no time zone involved). */
function addDays(day: string, n: number): string {
  return new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10);
}
