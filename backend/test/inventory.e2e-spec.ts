import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AuthProvider, Role, StockMovementType } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { createTestApp } from './helpers/app.js';

const RUN = crypto.randomUUID().slice(0, 8);

describe('Inventory (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let staff: string;
  let staffId: string;
  let customer: string;
  let categoryId: string;

  const api = () => request(app.getHttpServer());
  const as = (token = staff) => ({ Authorization: `Bearer ${token}` });

  async function tokenFor(name: string, role: Role) {
    const auth = app.get(AuthService);
    const email = `e2e-${RUN}-${name}@example.com`;
    const { refresh } = await auth.signInWithIdentity(
      {
        provider: AuthProvider.GOOGLE,
        providerUserId: `g-${RUN}-${name}`,
        email,
        emailVerified: true,
        name: `E2E ${RUN} ${name}`,
      },
      {},
    );
    const user = await prisma.user.update({ where: { email }, data: { role } });
    return { token: (await auth.refresh(refresh.token, {})).session.accessToken, id: user.id };
  }

  /** A product with one variant per entry: [stock, threshold]. Returns the variants in order. */
  async function product(name: string, stocks: [number, number][], basePrice = 10) {
    const res = await api()
      .post('/api/v1/admin/products')
      .set(as())
      .send({
        name: `E2E ${RUN} ${name}`,
        categoryId,
        basePrice,
        variants: stocks.map(([initialStock, lowStockThreshold], i) => ({
          size: ['S', 'M', 'L', 'XL', 'XXL'][i],
          color: 'Black',
          initialStock,
          lowStockThreshold,
        })),
      })
      .expect(201);
    return res.body.data.variants as { id: string; sku: string; stockQuantity: number }[];
  }

  const stockOf = async (variantId: string) =>
    (await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } })).stockQuantity;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    ({ token: staff, id: staffId } = await tokenFor('staff', Role.STAFF));
    ({ token: customer } = await tokenFor('customer', Role.CUSTOMER));
    categoryId = (
      await prisma.category.create({ data: { name: `E2E ${RUN}`, slug: `e2e-${RUN}-inv` } })
    ).id;
  });

  afterAll(async () => {
    await prisma.product.deleteMany({ where: { categoryId } });
    await prisma.category.delete({ where: { id: categoryId } });
    await prisma.auditLog.deleteMany({ where: { user: { name: { startsWith: `E2E ${RUN}` } } } });
    await prisma.user.deleteMany({ where: { name: { startsWith: `E2E ${RUN}` } } });
    await app.close();
  });

  it('customers cannot see or change inventory', async () => {
    await api().get('/api/v1/admin/inventory/summary').set(as(customer)).expect(403);
    await api().post('/api/v1/admin/inventory/stock-in').set(as(customer)).send({}).expect(403);
  });

  it('stock-in adds to several sizes at once and records who did it', async () => {
    const [s, m] = await product('Delivery', [
      [2, 5],
      [0, 5],
    ]);
    const res = await api()
      .post('/api/v1/admin/inventory/stock-in')
      .set(as())
      .send({
        items: [
          { variantId: s.id, quantity: 10 },
          { variantId: m.id, quantity: 4 },
        ],
        note: 'INV-2026-0042',
      })
      .expect(200);

    const byId = Object.fromEntries(
      res.body.data.map((r: { variantId: string }) => [r.variantId, r]),
    );
    expect(byId[s.id]).toMatchObject({ stockBefore: 2, stockAfter: 12 });
    expect(byId[m.id]).toMatchObject({ stockBefore: 0, stockAfter: 4 });

    const movement = await prisma.stockMovement.findFirstOrThrow({
      where: { variantId: s.id, type: StockMovementType.IN, quantity: 10 },
    });
    expect(movement).toMatchObject({
      stockAfter: 12,
      userId: staffId,
      reason: 'Stock in: INV-2026-0042',
    });
  });

  it('stock-in is all-or-nothing when one variant does not exist', async () => {
    const [s] = await product('Atomic', [[1, 0]]);
    const res = await api()
      .post('/api/v1/admin/inventory/stock-in')
      .set(as())
      .send({
        items: [
          { variantId: s.id, quantity: 5 },
          { variantId: crypto.randomUUID(), quantity: 5 },
        ],
      })
      .expect(404);
    expect(res.body.error.code).toBe('VARIANT_NOT_FOUND');
    expect(await stockOf(s.id)).toBe(1);
  });

  it('rejects quantity 0 or negative, and the same variant twice (rule 02)', async () => {
    const [s] = await product('Validation', [[1, 0]]);
    for (const items of [
      [{ variantId: s.id, quantity: 0 }],
      [{ variantId: s.id, quantity: -3 }],
      [
        { variantId: s.id, quantity: 1 },
        { variantId: s.id, quantity: 2 },
      ],
    ]) {
      await api().post('/api/v1/admin/inventory/stock-in').set(as()).send({ items }).expect(400);
    }
  });

  it('TC10: stock 10, remove 2 → 8 (delta adjustment with a reason)', async () => {
    const [s] = await product('TC10', [[10, 3]]);
    const res = await api()
      .post('/api/v1/admin/inventory/adjust')
      .set(as())
      .send({ mode: 'delta', variantId: s.id, quantity: -2, reason: 'DAMAGED', note: 'torn seam' })
      .expect(200);
    expect(res.body.data).toMatchObject({ stockBefore: 10, stockAfter: 8 });
    expect(await stockOf(s.id)).toBe(8);
    const movement = await prisma.stockMovement.findFirstOrThrow({
      where: { variantId: s.id, type: 'ADJUST' },
    });
    expect(movement).toMatchObject({ quantity: -2, stockAfter: 8, reason: 'DAMAGED: torn seam' });
  });

  it('TC06: cannot remove more than is in stock (stock 3, remove 5)', async () => {
    const [s] = await product('TC06', [[3, 1]]);
    const res = await api()
      .post('/api/v1/admin/inventory/adjust')
      .set(as())
      .send({ mode: 'delta', variantId: s.id, quantity: -5, reason: 'LOST' })
      .expect(409);
    expect(res.body.error).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      details: { available: 3, requested: 5 },
    });
    expect(await stockOf(s.id)).toBe(3);
  });

  it('stocktake "set" records the difference; same number → NO_CHANGE; OTHER needs a note', async () => {
    const [s] = await product('Stocktake', [[12, 2]]);
    const res = await api()
      .post('/api/v1/admin/inventory/adjust')
      .set(as())
      .send({ mode: 'set', variantId: s.id, quantity: 9, reason: 'COUNT' })
      .expect(200);
    expect(res.body.data).toMatchObject({ stockBefore: 12, stockAfter: 9 });
    const movement = await prisma.stockMovement.findFirstOrThrow({
      where: { variantId: s.id, type: 'ADJUST' },
    });
    expect(movement.quantity).toBe(-3);

    const same = await api()
      .post('/api/v1/admin/inventory/adjust')
      .set(as())
      .send({ mode: 'set', variantId: s.id, quantity: 9, reason: 'COUNT' })
      .expect(409);
    expect(same.body.error.code).toBe('NO_CHANGE');

    await api()
      .post('/api/v1/admin/inventory/adjust')
      .set(as())
      .send({ mode: 'delta', variantId: s.id, quantity: 1, reason: 'OTHER' })
      .expect(400);
  });

  it('10 simultaneous sales of the last 5 items: exactly 5 succeed, stock ends at 0', async () => {
    const [s] = await product('Race', [[5, 1]]);
    const inventory = app.get(InventoryService);

    const attempts = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        prisma.$transaction((tx) =>
          inventory.applyMovement(tx, { variantId: s.id, delta: -1, type: StockMovementType.SALE }),
        ),
      ),
    );
    expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(5);
    expect(
      attempts
        .filter((a) => a.status === 'rejected')
        .every((a) => (a as PromiseRejectedResult).reason.code === 'INSUFFICIENT_STOCK'),
    ).toBe(true);
    expect(await stockOf(s.id)).toBe(0);

    // The history adds up: opening 5, then five sales ending at 4, 3, 2, 1, 0.
    const sales = await prisma.stockMovement.findMany({ where: { variantId: s.id, type: 'SALE' } });
    expect(sales.map((m) => m.stockAfter).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4]);
    const sum = await prisma.stockMovement.aggregate({
      where: { variantId: s.id },
      _sum: { quantity: true },
    });
    expect(sum._sum.quantity).toBe(0);
  });

  it('history lists movements newest first with product, user and before/after', async () => {
    const [s] = await product('History', [[4, 1]]);
    await api()
      .post('/api/v1/admin/inventory/stock-in')
      .set(as())
      .send({ items: [{ variantId: s.id, quantity: 6 }] })
      .expect(200);
    await api()
      .post('/api/v1/admin/inventory/adjust')
      .set(as())
      .send({ mode: 'delta', variantId: s.id, quantity: -1, reason: 'DAMAGED' })
      .expect(200);

    const res = await api()
      .get(`/api/v1/admin/inventory/movements?variantId=${s.id}`)
      .set(as())
      .expect(200);
    expect(res.body.meta.total).toBe(3);
    expect(
      res.body.data.map((m: { type: string; quantity: number }) => [m.type, m.quantity]),
    ).toEqual([
      ['ADJUST', -1],
      ['IN', 6],
      ['IN', 4],
    ]);
    expect(res.body.data[0]).toMatchObject({
      stockBefore: 10,
      stockAfter: 9,
      product: { name: `E2E ${RUN} History` },
      user: { name: `E2E ${RUN} staff` },
    });

    const today = new Date().toISOString().slice(0, 10);
    const dated = await api()
      .get(`/api/v1/admin/inventory/movements?variantId=${s.id}&from=${today}`)
      .set(as())
      .expect(200);
    expect(dated.body.meta.total).toBe(3);
    const future = await api()
      .get(`/api/v1/admin/inventory/movements?variantId=${s.id}&from=2099-01-01`)
      .set(as())
      .expect(200);
    expect(future.body.meta.total).toBe(0);
    await api().get('/api/v1/admin/inventory/movements?from=yesterday').set(as()).expect(400);

    const onlyIn = await api()
      .get(`/api/v1/admin/inventory/movements?variantId=${s.id}&type=IN`)
      .set(as())
      .expect(200);
    expect(onlyIn.body.meta.total).toBe(2);
  });

  it('low-stock list uses each variant’s own threshold, emptiest first', async () => {
    const [empty, low, fine] = await product('Low', [
      [0, 2],
      [2, 2],
      [3, 2],
    ]);
    const res = await api()
      .get(
        `/api/v1/admin/inventory/low-stock?limit=100&search=${encodeURIComponent(`E2E ${RUN} Low`)}`,
      )
      .set(as())
      .expect(200);
    const ids = res.body.data.map((v: { id: string }) => v.id);
    expect(ids).toContain(empty.id);
    expect(ids).toContain(low.id);
    expect(ids).not.toContain(fine.id);
    expect(ids.indexOf(empty.id)).toBeLessThan(ids.indexOf(low.id));

    const out = await api()
      .get(
        `/api/v1/admin/inventory/low-stock?outOfStock=true&limit=100&search=${encodeURIComponent(`E2E ${RUN} Low`)}`,
      )
      .set(as())
      .expect(200);
    const outIds = out.body.data.map((v: { id: string }) => v.id);
    expect(outIds).toContain(empty.id);
    expect(outIds).not.toContain(low.id);
  });

  it('summary counts units and retail value', async () => {
    const before = (await api().get('/api/v1/admin/inventory/summary').set(as()).expect(200)).body
      .data;
    await product(
      'Summary',
      [
        [3, 1],
        [0, 1],
      ],
      20,
    );
    const after = (await api().get('/api/v1/admin/inventory/summary').set(as()).expect(200)).body
      .data;
    expect(after.variants - before.variants).toBe(2);
    expect(after.units - before.units).toBe(3);
    expect(after.outOfStock - before.outOfStock).toBe(1);
    expect(Number(after.retailValue) - Number(before.retailValue)).toBeCloseTo(60, 2);
  });

  it('a stock change refreshes the cached store page', async () => {
    const [s] = await product('Cache', [[1, 0]]);
    const slug = (
      await prisma.productVariant.findUniqueOrThrow({
        where: { id: s.id },
        include: { product: true },
      })
    ).product.slug;
    expect((await api().get(`/api/v1/store/products/${slug}`).expect(200)).body.data.inStock).toBe(
      true,
    );
    await api()
      .post('/api/v1/admin/inventory/adjust')
      .set(as())
      .send({ mode: 'set', variantId: s.id, quantity: 0, reason: 'LOST' })
      .expect(200);
    expect((await api().get(`/api/v1/store/products/${slug}`).expect(200)).body.data.inStock).toBe(
      false,
    );
  });
});
