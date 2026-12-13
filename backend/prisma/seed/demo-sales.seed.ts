import { createHash } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../src/config/env.schema.js';
import {
  OrderChannel,
  OrderStatus,
  PaymentProvider,
  PaymentStatus,
  Prisma,
  Role,
  StockMovementType,
  type PrismaClient,
} from '../../src/generated/prisma/client.js';
import { OrderNumberService } from '../../src/modules/orders/order-number.service.js';
import { random } from './demo-catalog.seed.js';

/** Marks every demo order, so the step never runs twice and demo orders are easy to spot. */
const DEMO_NOTE = 'Demo data';
const DAYS = 30;
const SHOP_UTC_OFFSET_HOURS = 7; // Asia/Phnom_Penh (no daylight saving)
const HOUR = 60 * 60 * 1000;
const PICKUP_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const STAFF = [
  { name: 'Sokha Chan', email: 'sokha.staff@example.com' },
  { name: 'Dara Sok', email: 'dara.staff@example.com' },
];

const NAMES = [
  'Dara Kim',
  'Sreymom Pich',
  'Vannak Heng',
  'Chanthy Lim',
  'Bopha Seng',
  'Rithy Chea',
  'Sophea Ouk',
  'Pisey Tan',
  'Kosal Mao',
  'Sreyleak Nhem',
  'Vuthy Prak',
  'Malis Keo',
  'Sovann Ly',
  'Rachana Huot',
  'Piseth Yim',
  'Leakhena Sok',
  'Chantrea Phan',
  'Samnang Touch',
  'Sothea Meas',
  'Kanha Long',
  'Visal Chhim',
  'Nary Uch',
  'Sokunthea Kong',
  'Ratanak Pov',
  'Sreypov Hang',
  'Monyroth Nuon',
  'Channary Sim',
  'Borey Hak',
  'Theary Chim',
  'Sopheak Ros',
  'Lina Vong',
  'Makara Sun',
  'Kimly Seang',
  'Phalla Eng',
  'Somaly Ngin',
  'Veasna Kun',
  'Chenda Ros',
  'Sambath Ly',
  'Davy Chhun',
  'Rotha Kim',
];
const ONLINE_CUSTOMERS = 26; // the rest are walk-in customers known by phone

interface VariantRow {
  id: string;
  sku: string;
  size: string;
  color: string;
  stock: number;
  unitPrice: Prisma.Decimal;
  productName: string;
}

interface Line {
  variant: VariantRow;
  quantity: number;
  unitPrice: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
}

type Fate = 'pos' | 'paid' | 'ready' | 'picked' | 'overdue' | 'refund' | 'expired' | 'cancelled';

/**
 * About a month of sales: counter sales in cash and online orders paid with Bakong, at shop
 * hours, more on weekends. Stock, stock history, payments, order numbers, pickup codes and the
 * order timeline are written the same way the app writes them, with the real past times.
 */
export async function seedDemoSales(prisma: PrismaClient): Promise<void> {
  if (await prisma.order.findFirst({ where: { note: DEMO_NOTE }, select: { id: true } })) {
    console.log('  - demo sales already there (skipped)');
    return;
  }
  const rand = random(1213);
  const between = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
  const chance = (p: number) => rand() < p;

  // ── People ────────────────────────────────────────────────
  const staff = [];
  for (const person of STAFF) {
    staff.push(
      await prisma.user.upsert({
        where: { email: person.email },
        update: {},
        create: { email: person.email, name: person.name, role: Role.STAFF },
        select: { id: true, name: true },
      }),
    );
  }

  const customers: { id: string; userId: string | null }[] = [];
  for (const [i, name] of NAMES.entries()) {
    const phone = `+85512${String(310000 + i * 7919).padStart(6, '0')}`;
    let userId: string | null = null;
    if (i < ONLINE_CUSTOMERS) {
      const email = `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`;
      const user = await prisma.user.upsert({
        where: { email },
        update: {},
        create: { email, name, role: Role.CUSTOMER },
        select: { id: true },
      });
      userId = user.id;
    }
    const customer = await prisma.customer.upsert({
      where: { phone },
      update: {},
      create: { name, phone, userId, email: userId ? undefined : null },
      select: { id: true, userId: true },
    });
    customers.push(customer);
  }
  const online = customers.filter((c) => c.userId);

  // ── What can be sold ──────────────────────────────────────
  const variants: VariantRow[] = (
    await prisma.productVariant.findMany({
      where: {
        isActive: true,
        stockQuantity: { gt: 2 },
        product: { isActive: true, deletedAt: null },
      },
      select: {
        id: true,
        sku: true,
        size: true,
        color: true,
        stockQuantity: true,
        price: true,
        product: { select: { name: true, basePrice: true } },
      },
      orderBy: { sku: 'asc' },
    })
  ).map((v) => ({
    id: v.id,
    sku: v.sku,
    size: v.size,
    color: v.color,
    stock: v.stockQuantity,
    unitPrice: v.price ?? v.product.basePrice,
    productName: v.product.name,
  }));
  if (variants.length < 20) {
    console.log(
      '  - demo sales skipped: not enough products in stock (run the demo catalogue first)',
    );
    return;
  }

  function pickLines(): Line[] {
    const lines: Line[] = [];
    const count = chance(0.6) ? 1 : chance(0.75) ? 2 : 3;
    for (let tries = 0; lines.length < count && tries < 30; tries++) {
      const variant = variants[Math.floor(rand() * variants.length)]!;
      if (variant.stock < 2 || lines.some((l) => l.variant.id === variant.id)) continue;
      const quantity = chance(0.85) ? 1 : 2;
      lines.push({
        variant,
        quantity,
        unitPrice: variant.unitPrice,
        lineTotal: variant.unitPrice.times(quantity),
      });
    }
    return lines;
  }

  // ── When ──────────────────────────────────────────────────
  const now = new Date();
  const localNow = new Date(now.getTime() + SHOP_UTC_OFFSET_HOURS * HOUR);
  const localMidnightUtc = (daysAgo: number) =>
    Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate() - daysAgo) -
    SHOP_UTC_OFFSET_HOURS * HOUR;

  const planned: { at: Date; daysAgo: number; channel: OrderChannel }[] = [];
  for (let daysAgo = DAYS; daysAgo >= 0; daysAgo--) {
    const start = localMidnightUtc(daysAgo);
    const weekday = new Date(start + SHOP_UTC_OFFSET_HOURS * HOUR).getUTCDay();
    const weekend = weekday === 0 || weekday === 6;
    const count = weekend ? between(10, 15) : between(6, 10);
    for (let i = 0; i < count; i++) {
      // Shop hours 9:00–20:30, busier in the evening
      const hour = 9 + Math.min(11.5, Math.sqrt(rand()) * 11.5);
      const at = new Date(start + hour * HOUR + between(0, 59) * 1000);
      if (at.getTime() > now.getTime() - 20 * 60 * 1000) continue;
      const onlineShare = daysAgo <= 1 ? 0.65 : 0.42; // recent online orders: work for the staff screens
      planned.push({
        at,
        daysAgo,
        channel: chance(onlineShare) ? OrderChannel.ONLINE : OrderChannel.POS,
      });
    }
  }
  planned.sort((a, b) => a.at.getTime() - b.at.getTime());

  // The online orders worth showing in a demo, besides the ordinary ones.
  const onlineIdx = planned.flatMap((p, i) => (p.channel === OrderChannel.ONLINE ? [i] : []));
  const special = new Map<number, Fate>();
  const closest = (daysAgo: number) =>
    onlineIdx.find((i) => planned[i]!.daysAgo === daysAgo && !special.has(i));
  const assign = (daysAgo: number, fate: Fate) => {
    const i = closest(daysAgo);
    if (i !== undefined) special.set(i, fate);
  };
  assign(9, 'overdue'); // paid, never collected: shows as overdue after 7 days
  assign(4, 'refund'); // paid after its hold ended, item sold meanwhile → refund
  for (const d of [21, 12, 2]) assign(d, 'expired'); // never paid
  for (const d of [17, 6]) assign(d, 'cancelled'); // cancelled by the customer

  const orderNumbers = new OrderNumberService({
    get: () => 'Asia/Phnom_Penh',
  } as unknown as ConfigService<Env, true>);
  const usedCodes = new Set(
    (
      await prisma.order.findMany({
        where: { pickupCode: { not: null } },
        select: { pickupCode: true },
      })
    ).map((o) => o.pickupCode!),
  );
  const pickupCode = () => {
    for (;;) {
      const code = Array.from(
        { length: 6 },
        () => PICKUP_ALPHABET[Math.floor(rand() * PICKUP_ALPHABET.length)],
      ).join('');
      if (!usedCodes.has(code)) {
        usedCodes.add(code);
        return code;
      }
    }
  };
  const minutes = (base: Date, min: number) => new Date(base.getTime() + min * 60 * 1000);
  const notAfterNow = (d: Date) =>
    d.getTime() > now.getTime() - 60_000 ? new Date(now.getTime() - 60_000) : d;

  // ── Write ─────────────────────────────────────────────────
  const counts: Record<Fate, number> = {
    pos: 0,
    paid: 0,
    ready: 0,
    picked: 0,
    overdue: 0,
    refund: 0,
    expired: 0,
    cancelled: 0,
  };
  let revenue = new Prisma.Decimal(0);

  for (const [index, plan] of planned.entries()) {
    const lines = pickLines();
    if (lines.length === 0) continue;
    const total = lines.reduce((sum, l) => sum.plus(l.lineTotal), new Prisma.Decimal(0));
    const cashier = staff[index % staff.length]!;

    let fate: Fate;
    if (plan.channel === OrderChannel.POS) fate = 'pos';
    else if (special.has(index)) fate = special.get(index)!;
    else if (plan.daysAgo >= 3) fate = 'picked';
    else if (plan.daysAgo === 2) fate = chance(0.4) ? 'ready' : 'picked';
    else if (plan.daysAgo === 1) fate = chance(0.7) ? 'ready' : 'paid';
    else fate = chance(0.7) ? 'paid' : 'ready';

    const customer =
      fate === 'pos'
        ? chance(0.35)
          ? customers[Math.floor(rand() * customers.length)]!
          : null
        : online[Math.floor(rand() * online.length)]!;

    const at = plan.at;
    const sold = fate !== 'expired' && fate !== 'cancelled' && fate !== 'refund';
    const paidAt =
      fate === 'pos'
        ? at
        : fate === 'expired' || fate === 'cancelled'
          ? null
          : notAfterNow(minutes(at, between(1, 6)));
    const readyAt =
      fate === 'ready' || fate === 'picked' || fate === 'overdue'
        ? notAfterNow(minutes(paidAt!, between(30, 180)))
        : null;
    const pickedUpAt =
      fate === 'pos'
        ? at
        : fate === 'picked'
          ? notAfterNow(
              new Date(readyAt!.getTime() + between(2, plan.daysAgo >= 3 ? 40 : 20) * HOUR),
            )
          : null;
    const status: OrderStatus = {
      pos: OrderStatus.PICKED_UP,
      picked: OrderStatus.PICKED_UP,
      paid: OrderStatus.PAID,
      ready: OrderStatus.READY_FOR_PICKUP,
      overdue: OrderStatus.READY_FOR_PICKUP,
      refund: OrderStatus.EXPIRED,
      expired: OrderStatus.EXPIRED,
      cancelled: OrderStatus.CANCELLED,
    }[fate];
    const lastChange = pickedUpAt ?? readyAt ?? paidAt ?? minutes(at, 15);

    await prisma.$transaction(async (tx) => {
      const orderNo = await orderNumbers.next(tx, at);
      const isOnline = plan.channel === OrderChannel.ONLINE;
      const qr = isOnline ? createHash('md5').update(`${orderNo}-demo`).digest('hex') : null;

      const order = await tx.order.create({
        data: {
          orderNo,
          channel: plan.channel,
          status,
          customerId: customer?.id ?? null,
          createdById: isOnline ? null : cashier.id,
          pickedUpById: pickedUpAt ? cashier.id : null,
          subtotal: total,
          total,
          note: DEMO_NOTE,
          pickupCode: isOnline && paidAt && fate !== 'refund' ? pickupCode() : null,
          issue: fate === 'refund' ? 'PAID_BUT_OUT_OF_STOCK' : null,
          expiresAt: isOnline ? minutes(at, 15) : null,
          paidAt,
          readyAt,
          pickedUpAt,
          createdAt: at,
          updatedAt: lastChange,
          items: {
            create: lines.map((l) => ({
              variantId: l.variant.id,
              productName: l.variant.productName,
              sku: l.variant.sku,
              size: l.variant.size,
              color: l.variant.color,
              quantity: l.quantity,
              unitPrice: l.unitPrice,
              lineTotal: l.lineTotal,
            })),
          },
        },
        select: { id: true },
      });

      if (fate === 'pos') {
        const cashReceived = total.dividedBy(5).ceil().times(5); // customers pay with round notes
        await tx.payment.create({
          data: {
            orderId: order.id,
            provider: PaymentProvider.CASH,
            status: PaymentStatus.PAID,
            amount: total,
            cashReceived: chance(0.5) ? total : cashReceived,
            paidAt: at,
            createdAt: at,
          },
        });
      } else if (fate !== 'cancelled') {
        await tx.payment.create({
          data: {
            orderId: order.id,
            provider: PaymentProvider.BAKONG,
            status: paidAt ? PaymentStatus.PAID : PaymentStatus.EXPIRED,
            amount: total,
            externalRef: qr,
            expiresAt: minutes(at, 15),
            paidAt,
            createdAt: at,
          },
        });
      }

      if (sold) {
        for (const line of [...lines].sort((a, b) => a.variant.id.localeCompare(b.variant.id))) {
          const rows = await tx.$queryRaw<{ stock_quantity: number }[]>`
            UPDATE product_variants SET stock_quantity = stock_quantity - ${line.quantity}
             WHERE id = ${line.variant.id}::uuid AND stock_quantity >= ${line.quantity}
            RETURNING stock_quantity`;
          if (rows.length === 0) throw new Error(`Demo sale would oversell ${line.variant.sku}`);
          line.variant.stock = rows[0]!.stock_quantity;
          await tx.stockMovement.create({
            data: {
              variantId: line.variant.id,
              type: StockMovementType.SALE,
              quantity: -line.quantity,
              stockAfter: line.variant.stock,
              reason: `${isOnline ? 'Online order' : 'POS sale'} ${orderNo}`,
              orderId: order.id,
              userId: isOnline ? null : cashier.id,
              createdAt: paidAt!,
            },
          });
        }
      }

      // The order's timeline (what staff see in "History")
      const events: Prisma.AuditLogCreateManyInput[] = [];
      const event = (
        userId: string | null,
        action: string,
        when: Date,
        after: Prisma.InputJsonValue,
      ) =>
        events.push({
          userId,
          action,
          entity: 'order',
          entityId: order.id,
          after,
          createdAt: when,
        });
      if (fate === 'pos') {
        event(cashier.id, 'order.pos_sale', at, {
          orderNo,
          total: total.toFixed(2),
          lines: lines.length,
        });
      } else {
        event(customer!.userId, 'order.checkout', at, { orderNo, total: total.toFixed(2) });
        if (paidAt && fate !== 'refund')
          event(null, 'order.paid', paidAt, { orderNo, provider: 'BAKONG' });
        if (fate === 'refund') event(null, 'payment.paid_out_of_stock', paidAt!, { orderNo });
        if (fate === 'cancelled')
          event(customer!.userId, 'order.cancel', minutes(at, between(2, 10)), { orderNo });
        if (readyAt) event(cashier.id, 'order.ready', readyAt, { status: 'READY_FOR_PICKUP' });
        if (pickedUpAt) event(cashier.id, 'order.pickup', pickedUpAt, { status: 'PICKED_UP' });
      }
      await tx.auditLog.createMany({ data: events });
    });

    counts[fate]++;
    if (sold) revenue = revenue.plus(total);
  }

  // Opening stock came before the first sale; customers were created at their first order.
  const start = new Date(localMidnightUtc(DAYS));
  await prisma.stockMovement.updateMany({
    where: { reason: { startsWith: 'Opening stock' }, createdAt: { gte: start } },
    data: { createdAt: new Date(start.getTime() - 2 * 24 * HOUR) },
  });
  await prisma.$executeRaw`
    UPDATE customers c SET created_at = first.at
      FROM (SELECT customer_id, min(created_at) AS at FROM orders WHERE note = ${DEMO_NOTE} GROUP BY customer_id) first
     WHERE c.id = first.customer_id AND first.at < c.created_at`;

  const orders = Object.values(counts).reduce((a, b) => a + b, 0);
  console.log(
    `  ✓ demo sales: ${orders} orders over ${DAYS} days, $${revenue.toFixed(2)} sold ` +
      `(${counts.pos} at the counter, ${counts.picked} online picked up, ${counts.ready} ready, ` +
      `${counts.paid} to prepare, ${counts.overdue} overdue, ${counts.refund} to refund, ` +
      `${counts.expired} unpaid, ${counts.cancelled} cancelled)`,
  );
}
