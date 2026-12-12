import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AuthProvider, Role } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { createTestApp } from './helpers/app.js';

const RUN = crypto.randomUUID().slice(0, 8);

interface Variant {
  id: string;
  sku: string;
}

describe('POS sale (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let cashier: { token: string; id: string };
  let customerToken: string;
  let categoryId: string;

  const api = () => request(app.getHttpServer());
  const as = (token = cashier.token) => ({ Authorization: `Bearer ${token}` });

  async function signIn(name: string, role: Role) {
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

  /** A product with variants [stock, price override?]. */
  async function product(
    name: string,
    basePrice: number | string,
    variants: [number, string?, string?][],
  ) {
    const res = await api()
      .post('/api/v1/admin/products')
      .set(as())
      .send({
        name: `E2E ${RUN} ${name}`,
        categoryId,
        basePrice,
        variants: variants.map(([initialStock, price, barcode], i) => ({
          size: ['S', 'M', 'L', 'XL'][i],
          color: 'Black',
          initialStock,
          ...(price && { price }),
          ...(barcode && { barcode }),
        })),
      })
      .expect(201);
    return res.body.data as { id: string; variants: Variant[] };
  }

  const stockOf = async (id: string) =>
    (await prisma.productVariant.findUniqueOrThrow({ where: { id } })).stockQuantity;
  const sale = (body: Record<string, unknown>, headers: Record<string, string> = {}) =>
    api().post('/api/v1/admin/pos/sales').set(as()).set(headers).send(body);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    cashier = await signIn('cashier', Role.STAFF);
    customerToken = (await signIn('shopper', Role.CUSTOMER)).token;
    categoryId = (
      await prisma.category.create({ data: { name: `E2E ${RUN}`, slug: `e2e-${RUN}-pos` } })
    ).id;
  });

  afterAll(async () => {
    const orders = await prisma.order.findMany({
      where: { createdById: cashier.id },
      select: { id: true },
    });
    await prisma.auditLog.deleteMany({ where: { user: { name: { startsWith: `E2E ${RUN}` } } } });
    await prisma.stockMovement.deleteMany({ where: { orderId: { in: orders.map((o) => o.id) } } });
    await prisma.order.deleteMany({ where: { id: { in: orders.map((o) => o.id) } } });
    await prisma.product.deleteMany({ where: { categoryId } });
    await prisma.category.delete({ where: { id: categoryId } });
    await prisma.customer.deleteMany({ where: { name: { startsWith: `E2E ${RUN}` } } });
    await prisma.user.deleteMany({ where: { name: { startsWith: `E2E ${RUN}` } } });
    await app.close();
  });

  it('TC05: 2 shirts × $10 = $20, paid $50 cash → change $30, stock 20 → 18', async () => {
    const shirt = await product('Shirt', 10, [[20]]);
    const variant = shirt.variants[0]!;

    const res = await sale({
      items: [{ variantId: variant.id, quantity: 2 }],
      payment: { method: 'CASH', cashReceived: 50 },
    }).expect(201);

    const order = res.body.data;
    expect(order).toMatchObject({
      channel: 'POS',
      status: 'PICKED_UP',
      subtotal: '20.00',
      total: '20.00',
      currency: 'USD',
      itemCount: 2,
      customer: null,
      createdBy: { id: cashier.id },
    });
    expect(order.orderNo).toMatch(/^ORD-\d{8}-\d{4}$/);
    expect(order.items).toEqual([
      expect.objectContaining({
        variantId: variant.id,
        sku: variant.sku,
        quantity: 2,
        unitPrice: '10.00',
        lineTotal: '20.00',
      }),
    ]);
    expect(order.payments).toEqual([
      expect.objectContaining({
        provider: 'CASH',
        status: 'PAID',
        amount: '20.00',
        cashReceived: '50.00',
        change: '30.00',
      }),
    ]);
    expect(order.paidAt).not.toBeNull();
    expect(order.pickedUpAt).not.toBeNull();

    expect(await stockOf(variant.id)).toBe(18);
    const movement = await prisma.stockMovement.findFirstOrThrow({ where: { orderId: order.id } });
    expect(movement).toMatchObject({
      type: 'SALE',
      quantity: -2,
      stockAfter: 18,
      userId: cashier.id,
    });
  });

  it('TC06: stock 3, request 5 → refused with a warning; nothing sold, no order', async () => {
    const tee = await product('Short Tee', 10, [[3]]);
    const before = await prisma.order.count({ where: { createdById: cashier.id } });

    const res = await sale({
      items: [{ variantId: tee.variants[0]!.id, quantity: 5 }],
      payment: { method: 'CASH', cashReceived: 100 },
    }).expect(409);

    expect(res.body.error).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      details: { available: 3, requested: 5 },
    });
    expect(await stockOf(tee.variants[0]!.id)).toBe(3);
    expect(await prisma.order.count({ where: { createdById: cashier.id } })).toBe(before);
  });

  it('all or nothing: one short line cancels the whole sale', async () => {
    const plenty = await product('Plenty', 5, [[50]]);
    const scarce = await product('Scarce', 5, [[1]]);
    await sale({
      items: [
        { variantId: plenty.variants[0]!.id, quantity: 3 },
        { variantId: scarce.variants[0]!.id, quantity: 2 },
      ],
      payment: { method: 'CASH', cashReceived: 100 },
    }).expect(409);
    expect(await stockOf(plenty.variants[0]!.id)).toBe(50);
  });

  it('prices come from the server (exact decimals, variant overrides); clients cannot send prices', async () => {
    const jeans = await product('Jeans', '12.35', [[10], [10, '15.99']]);
    const [regular, override] = jeans.variants as [Variant, Variant];

    const res = await sale({
      items: [
        { variantId: regular.id, quantity: 3 },
        { variantId: override.id, quantity: 1 },
      ],
      payment: { method: 'CASH', cashReceived: '60' },
    }).expect(201);
    // 3 × 12.35 + 15.99 = 37.05 + 15.99 = 53.04 (no floating point drift)
    expect(res.body.data).toMatchObject({ total: '53.04' });
    expect(res.body.data.payments[0].change).toBe('6.96');

    await sale({
      items: [{ variantId: regular.id, quantity: 1, unitPrice: '0.01' }],
      payment: { method: 'CASH', cashReceived: 1 },
    }).expect(400);
  });

  it('the same item twice becomes one line', async () => {
    const socks = await product('Socks', 2, [[10]]);
    const id = socks.variants[0]!.id;
    const res = await sale({
      items: [
        { variantId: id, quantity: 1 },
        { variantId: id, quantity: 2 },
      ],
      payment: { method: 'CASH', cashReceived: 6 },
    }).expect(201);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0]).toMatchObject({ quantity: 3, lineTotal: '6.00' });
    expect(res.body.data.payments[0].change).toBe('0.00');
  });

  it('refuses not enough cash, quantity 0, and items not for sale', async () => {
    const hat = await product('Hat', 8, [[10]]);
    const id = hat.variants[0]!.id;

    const short = await sale({
      items: [{ variantId: id, quantity: 2 }],
      payment: { method: 'CASH', cashReceived: 15 },
    }).expect(400);
    expect(short.body.error).toMatchObject({
      code: 'CASH_NOT_ENOUGH',
      details: { total: '16.00', cashReceived: '15.00' },
    });

    await sale({
      items: [{ variantId: id, quantity: 0 }],
      payment: { method: 'CASH', cashReceived: 15 },
    }).expect(400);

    await api()
      .patch(`/api/v1/admin/products/${hat.id}`)
      .set(as())
      .send({ isActive: false })
      .expect(200);
    const hidden = await sale({
      items: [{ variantId: id, quantity: 1 }],
      payment: { method: 'CASH', cashReceived: 15 },
    }).expect(409);
    expect(hidden.body.error.code).toBe('ITEM_NOT_AVAILABLE');
    expect(await stockOf(id)).toBe(10);
  });

  it('records the customer: existing, new, or new phone that is already known', async () => {
    const belt = await product('Belt', 7, [[20]]);
    const line = [{ variantId: belt.variants[0]!.id, quantity: 1 }];
    const pay = { method: 'CASH', cashReceived: 10 };
    const phone = `097${(Number.parseInt(RUN.slice(0, 4), 16) % 9000) + 1000}${Math.floor(Math.random() * 900 + 100)}`;

    const created = await sale({
      items: line,
      payment: pay,
      newCustomer: { name: `E2E ${RUN} Walk-in`, phone },
    }).expect(201);
    const customerId = created.body.data.customer.id;
    expect(created.body.data.customer).toMatchObject({
      name: `E2E ${RUN} Walk-in`,
      phoneDisplay: `${phone.slice(0, 3)} ${phone.slice(3, 6)} ${phone.slice(6)}`,
    });

    const again = await sale({
      items: line,
      payment: pay,
      newCustomer: { name: 'Typed again', phone },
    }).expect(201);
    expect(again.body.data.customer.id).toBe(customerId);

    const byId = await sale({ items: line, payment: pay, customerId }).expect(201);
    expect(byId.body.data.customer.id).toBe(customerId);

    const stats = await api().get(`/api/v1/admin/customers/${customerId}`).set(as()).expect(200);
    expect(stats.body.data).toMatchObject({ orderCount: 3, totalSpent: '21.00' });
  });

  it('Idempotency-Key: a double click or retry never sells twice', async () => {
    const cap = await product('Cap', 5, [[10]]);
    const body = {
      items: [{ variantId: cap.variants[0]!.id, quantity: 1 }],
      payment: { method: 'CASH', cashReceived: 5 },
    };
    const key = { 'Idempotency-Key': crypto.randomUUID() };

    const [a, b] = await Promise.all([sale(body, key), sale(body, key)]);
    const statuses = [a.status, b.status].sort((x, y) => x - y);
    expect(statuses[0]).toBe(201);
    expect([201, 409]).toContain(statuses[1]);

    const retry = await sale(body, key).expect(201);
    expect(retry.body.data.id).toBe((a.status === 201 ? a : b).body.data.id);
    expect(await stockOf(cap.variants[0]!.id)).toBe(9);

    await sale(body, { 'Idempotency-Key': 'bad key!' }).expect(400);
  });

  it('simultaneous sales get unique, consecutive order numbers', async () => {
    const pin = await product('Pin', 1, [[100]]);
    const body = {
      items: [{ variantId: pin.variants[0]!.id, quantity: 1 }],
      payment: { method: 'CASH', cashReceived: 1 },
    };
    const results = await Promise.all(Array.from({ length: 6 }, () => sale(body)));
    expect(results.every((r) => r.status === 201)).toBe(true);
    const numbers = results
      .map((r) => Number(r.body.data.orderNo.split('-')[2]))
      .sort((x, y) => x - y);
    expect(new Set(numbers).size).toBe(6);
    expect(numbers[5]! - numbers[0]!).toBe(5);
    expect(await stockOf(pin.variants[0]!.id)).toBe(94);
  });

  it('scan finds an item by barcode or SKU (any case)', async () => {
    const barcode = `885${Date.now().toString().slice(-9)}`;
    const scarf = await product('Scarf', 9, [[4, undefined, barcode]]);
    const byBarcode = await api()
      .get(`/api/v1/admin/pos/scan?code=${barcode}`)
      .set(as())
      .expect(200);
    expect(byBarcode.body.data).toMatchObject({
      variantId: scarf.variants[0]!.id,
      price: '9.00',
      stockQuantity: 4,
      forSale: true,
    });
    const bySku = await api()
      .get(`/api/v1/admin/pos/scan?code=${scarf.variants[0]!.sku.toLowerCase()}`)
      .set(as())
      .expect(200);
    expect(bySku.body.data.variantId).toBe(scarf.variants[0]!.id);
    await api().get('/api/v1/admin/pos/scan?code=NOPE-000').set(as()).expect(404);
  });

  it('order list and detail for staff; customers are refused', async () => {
    const bag = await product('Bag', 30, [[5]]);
    const created = await sale({
      items: [{ variantId: bag.variants[0]!.id, quantity: 1 }],
      payment: { method: 'CASH', cashReceived: 30 },
    }).expect(201);
    const { id, orderNo } = created.body.data;

    const list = await api()
      .get(`/api/v1/admin/orders?search=${orderNo}&channel=POS`)
      .set(as())
      .expect(200);
    expect(list.body.data).toEqual([
      expect.objectContaining({
        id,
        orderNo,
        total: '30.00',
        paymentMethod: 'CASH',
        status: 'PICKED_UP',
        lines: 1,
      }),
    ]);
    const detail = await api().get(`/api/v1/admin/orders/${id}`).set(as()).expect(200);
    expect(detail.body.data.items[0].productName).toBe(`E2E ${RUN} Bag`);

    await api().get('/api/v1/admin/orders').set(as(customerToken)).expect(403);
    await api().post('/api/v1/admin/pos/sales').set(as(customerToken)).send({}).expect(403);
  });

  it('a receipt never changes when the product is renamed or repriced later', async () => {
    const coat = await product('Coat', 40, [[5]]);
    const created = await sale({
      items: [{ variantId: coat.variants[0]!.id, quantity: 1 }],
      payment: { method: 'CASH', cashReceived: 40 },
    }).expect(201);
    await api()
      .patch(`/api/v1/admin/products/${coat.id}`)
      .set(as())
      .send({ name: 'Renamed Coat', basePrice: 99 })
      .expect(200);
    const detail = await api()
      .get(`/api/v1/admin/orders/${created.body.data.id}`)
      .set(as())
      .expect(200);
    expect(detail.body.data.items[0]).toMatchObject({
      productName: `E2E ${RUN} Coat`,
      unitPrice: '40.00',
    });
    expect(detail.body.data.total).toBe('40.00');
  });
});
