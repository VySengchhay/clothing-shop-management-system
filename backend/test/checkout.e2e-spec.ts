import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AuthProvider, OrderStatus, Role } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { createTestApp } from './helpers/app.js';

const RUN = crypto.randomUUID().slice(0, 8);
let phoneSeq = 0;
const phone = () =>
  `096${((Number.parseInt(RUN, 16) % 9000) + 1000).toString()}${(phoneSeq++).toString().padStart(3, '0')}`;

describe('Cart & checkout (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let staff: string;
  let categoryId: string;

  const api = () => request(app.getHttpServer());
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function signIn(name: string, role: Role = Role.CUSTOMER) {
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

  async function variant(name: string, stock: number, price = 10) {
    const res = await api()
      .post('/api/v1/admin/products')
      .set(as(staff))
      .send({
        name: `E2E ${RUN} ${name}`,
        categoryId,
        basePrice: price,
        variants: [{ size: 'M', color: 'Blue', initialStock: stock }],
      })
      .expect(201);
    return {
      id: res.body.data.variants[0].id as string,
      productId: res.body.data.id as string,
      slug: res.body.data.slug as string,
    };
  }

  const put = (token: string, variantId: string, quantity: number) =>
    api().put(`/api/v1/me/cart/items/${variantId}`).set(as(token)).send({ quantity });
  const checkout = (
    token: string,
    body: Record<string, unknown> = {},
    headers: Record<string, string> = {},
  ) => api().post('/api/v1/me/checkout').set(as(token)).set(headers).send(body);
  const stockOf = async (id: string) =>
    (await prisma.productVariant.findUniqueOrThrow({ where: { id } })).stockQuantity;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    staff = (await signIn('staff', Role.STAFF)).token;
    categoryId = (
      await prisma.category.create({ data: { name: `E2E ${RUN}`, slug: `e2e-${RUN}-shop` } })
    ).id;
  });

  afterAll(async () => {
    const ours = { name: { startsWith: `E2E ${RUN}` } };
    const orders = await prisma.order.findMany({ where: { customer: ours }, select: { id: true } });
    const posOrders = await prisma.order.findMany({
      where: { createdBy: ours },
      select: { id: true },
    });
    const ids = [...orders, ...posOrders].map((o) => o.id);
    await prisma.stockMovement.deleteMany({ where: { orderId: { in: ids } } });
    await prisma.order.deleteMany({ where: { id: { in: ids } } });
    await prisma.product.deleteMany({ where: { categoryId } });
    await prisma.category.delete({ where: { id: categoryId } });
    await prisma.customer.deleteMany({ where: ours });
    await prisma.auditLog.deleteMany({ where: { user: ours } });
    await prisma.user.deleteMany({ where: ours });
    await app.close();
  });

  describe('cart', () => {
    it('add, change, show prices and totals, remove, clear', async () => {
      const shopper = await signIn('cart');
      const tee = await variant('Cart Tee', 10, 12.5);
      const cap = await variant('Cart Cap', 10, 3);

      await put(shopper.token, tee.id, 2).expect(200);
      const res = await put(shopper.token, cap.id, 3).expect(200);
      expect(res.body.data).toMatchObject({ itemCount: 5, subtotal: '34.00', canCheckout: true });
      expect(res.body.data.items[0]).toMatchObject({
        variantId: tee.id,
        unitPrice: '12.50',
        lineTotal: '25.00',
        status: 'OK',
        available: 10,
      });

      expect((await put(shopper.token, cap.id, 0).expect(200)).body.data.items).toHaveLength(1);
      await api().delete(`/api/v1/me/cart/items/${tee.id}`).set(as(shopper.token)).expect(200);
      await put(shopper.token, tee.id, 1).expect(200);
      const cleared = await api().delete('/api/v1/me/cart').set(as(shopper.token)).expect(200);
      expect(cleared.body.data).toMatchObject({
        items: [],
        itemCount: 0,
        subtotal: '0.00',
        canCheckout: false,
      });
    });

    it('flags lines that are short or no longer sold, and blocks checkout', async () => {
      const shopper = await signIn('flags');
      const few = await variant('Few', 2);
      const gone = await variant('Gone', 5);
      await put(shopper.token, few.id, 3).expect(200);
      await put(shopper.token, gone.id, 1).expect(200);
      await api()
        .patch(`/api/v1/admin/products/${gone.productId}`)
        .set(as(staff))
        .send({ isActive: false })
        .expect(200);

      const res = await api().get('/api/v1/me/cart').set(as(shopper.token)).expect(200);
      const byId = Object.fromEntries(
        res.body.data.items.map((i: { variantId: string }) => [i.variantId, i]),
      );
      expect(byId[few.id]).toMatchObject({ status: 'NOT_ENOUGH_STOCK', available: 2 });
      expect(byId[gone.id]).toMatchObject({ status: 'UNAVAILABLE', available: 0 });
      expect(res.body.data.canCheckout).toBe(false);

      await put(shopper.token, gone.id, 2).expect(409); // cannot add more of a hidden product
    });

    it('merges the guest cart after login (adds, caps at 20, skips unknown items)', async () => {
      const shopper = await signIn('merge');
      const tee = await variant('Merge Tee', 50);
      await put(shopper.token, tee.id, 15).expect(200);
      const res = await api()
        .post('/api/v1/me/cart/merge')
        .set(as(shopper.token))
        .send({
          items: [
            { variantId: tee.id, quantity: 10 },
            { variantId: crypto.randomUUID(), quantity: 1 },
          ],
        })
        .expect(201);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0].quantity).toBe(20);
    });
  });

  describe('checkout', () => {
    it('needs a phone the first time, then creates an order holding the items for 15 minutes', async () => {
      const shopper = await signIn('buyer');
      const tee = await variant('Hold Tee', 5, 10);
      await put(shopper.token, tee.id, 2).expect(200);

      const noPhone = await checkout(shopper.token).expect(400);
      expect(noPhone.body.error.code).toBe('PHONE_REQUIRED');

      const before = Date.now();
      const res = await checkout(shopper.token, { phone: phone(), note: 'I come Saturday' }).expect(
        201,
      );
      const order = res.body.data;
      expect(order).toMatchObject({
        channel: 'ONLINE',
        status: 'PENDING_PAYMENT',
        total: '20.00',
        note: 'I come Saturday',
        pickupCode: null,
        payments: [],
      });
      expect(order.orderNo).toMatch(/^ORD-\d{8}-\d{4}$/);
      const holdMs = new Date(order.expiresAt).getTime() - before;
      expect(holdMs).toBeGreaterThan(14 * 60_000);
      expect(holdMs).toBeLessThanOrEqual(15 * 60_000 + 5_000);
      expect(order.createdBy).toBeUndefined(); // staff fields hidden from shoppers

      // Rule 05: real stock is unchanged until payment, but the units are held.
      expect(await stockOf(tee.id)).toBe(5);
      const cart = await api().get('/api/v1/me/cart').set(as(shopper.token)).expect(200);
      expect(cart.body.data.items).toEqual([]);
      const page = await api().get(`/api/v1/store/products/${tee.slug}`).expect(200);
      expect(page.body.data.variants[0].available).toBe(3);

      // The phone is remembered for next time.
      const me = await api().get('/api/v1/me/customer').set(as(shopper.token)).expect(200);
      expect(me.body.data.phone).not.toBeNull();
    });

    it('two shoppers race for the last item: exactly one gets it', async () => {
      const last = await variant('Last One', 1);
      const a = await signIn('racer-a');
      const b = await signIn('racer-b');
      await put(a.token, last.id, 1).expect(200);
      await put(b.token, last.id, 1).expect(200);

      const results = await Promise.all([
        checkout(a.token, { phone: phone() }),
        checkout(b.token, { phone: phone() }),
      ]);
      expect(results.map((r) => r.status).sort((x, y) => x - y)).toEqual([201, 409]);
      const loser = results.find((r) => r.status === 409)!;
      expect(loser.body.error).toMatchObject({
        code: 'INSUFFICIENT_STOCK',
        details: { available: 0 },
      });
    });

    it('the counter (POS) cannot sell what an online customer is paying for', async () => {
      const one = await variant('Held At Counter', 1);
      const shopper = await signIn('holder');
      await put(shopper.token, one.id, 1).expect(200);
      await checkout(shopper.token, { phone: phone() }).expect(201);

      const pos = await api()
        .post('/api/v1/admin/pos/sales')
        .set(as(staff))
        .send({
          items: [{ variantId: one.id, quantity: 1 }],
          payment: { method: 'CASH', cashReceived: 10 },
        })
        .expect(409);
      expect(pos.body.error).toMatchObject({
        code: 'INSUFFICIENT_STOCK',
        details: { available: 0 },
      });
    });

    it('when the 15 minutes pass, the hold ends and the order shows EXPIRED', async () => {
      const item = await variant('Expire', 1);
      const shopper = await signIn('slowpayer');
      await put(shopper.token, item.id, 1).expect(200);
      const order = (await checkout(shopper.token, { phone: phone() }).expect(201)).body.data;

      await prisma.order.update({
        where: { id: order.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });

      const mine = await api()
        .get(`/api/v1/me/orders/${order.id}`)
        .set(as(shopper.token))
        .expect(200);
      expect(mine.body.data.status).toBe('EXPIRED');
      await api()
        .post('/api/v1/admin/pos/sales')
        .set(as(staff))
        .send({
          items: [{ variantId: item.id, quantity: 1 }],
          payment: { method: 'CASH', cashReceived: 10 },
        })
        .expect(201);
    });

    it('cancel an unpaid order releases its items; a paid order cannot be cancelled', async () => {
      const item = await variant('Cancel', 1);
      const shopper = await signIn('canceller');
      await put(shopper.token, item.id, 1).expect(200);
      const order = (await checkout(shopper.token, { phone: phone() }).expect(201)).body.data;

      const cancelled = await api()
        .post(`/api/v1/me/orders/${order.id}/cancel`)
        .set(as(shopper.token))
        .expect(200);
      expect(cancelled.body.data.status).toBe('CANCELLED');
      const page = await api().get(`/api/v1/store/products/${item.slug}`).expect(200);
      expect(page.body.data.variants[0].available).toBe(1);

      await api().post(`/api/v1/me/orders/${order.id}/cancel`).set(as(shopper.token)).expect(409);

      // Pretend another order was paid: it can never be cancelled.
      await put(shopper.token, item.id, 1).expect(200);
      const paid = (await checkout(shopper.token).expect(201)).body.data;
      await prisma.order.update({
        where: { id: paid.id },
        data: { status: OrderStatus.PAID, paidAt: new Date() },
      });
      const res = await api()
        .post(`/api/v1/me/orders/${paid.id}/cancel`)
        .set(as(shopper.token))
        .expect(409);
      expect(res.body.error).toMatchObject({
        code: 'ORDER_CANNOT_BE_CANCELLED',
        details: { status: 'PAID' },
      });
    });

    it('at most 2 unpaid orders per customer (no hoarding)', async () => {
      const item = await variant('Hoard', 20);
      const shopper = await signIn('hoarder');
      const p = phone();
      for (let i = 0; i < 2; i++) {
        await put(shopper.token, item.id, 1).expect(200);
        await checkout(shopper.token, { phone: p }).expect(201);
      }
      await put(shopper.token, item.id, 1).expect(200);
      const res = await checkout(shopper.token).expect(409);
      expect(res.body.error.code).toBe('TOO_MANY_PENDING_ORDERS');
    });

    it('Idempotency-Key: a double click creates one order', async () => {
      const item = await variant('Double Click', 10);
      const shopper = await signIn('clicker');
      await put(shopper.token, item.id, 1).expect(200);
      const key = { 'Idempotency-Key': crypto.randomUUID() };
      const first = await checkout(shopper.token, { phone: phone() }, key).expect(201);
      const again = await checkout(shopper.token, {}, key).expect(201);
      expect(again.body.data.id).toBe(first.body.data.id);
      expect(await prisma.order.count({ where: { customer: { userId: shopper.id } } })).toBe(1);
    });

    it('an empty cart cannot be checked out; a phone of another customer is refused', async () => {
      const shopper = await signIn('empty');
      expect((await checkout(shopper.token, { phone: phone() }).expect(400)).body.error.code).toBe(
        'CART_EMPTY',
      );

      const taken = phone();
      await api()
        .post('/api/v1/admin/customers')
        .set(as(staff))
        .send({ name: `E2E ${RUN} Phone Owner`, phone: taken })
        .expect(201);
      const item = await variant('Phone Clash', 5);
      await put(shopper.token, item.id, 1).expect(200);
      expect((await checkout(shopper.token, { phone: taken }).expect(409)).body.error.code).toBe(
        'PHONE_IN_USE',
      );
    });
  });

  describe('my orders', () => {
    it('lists only my orders; someone else’s order is not found', async () => {
      const item = await variant('Mine', 10);
      const me = await signIn('owner');
      const other = await signIn('snoop');
      await put(me.token, item.id, 1).expect(200);
      const order = (await checkout(me.token, { phone: phone() }).expect(201)).body.data;

      const list = await api().get('/api/v1/me/orders').set(as(me.token)).expect(200);
      expect(list.body.data.map((o: { id: string }) => o.id)).toEqual([order.id]);
      await api().get(`/api/v1/me/orders/${order.id}`).set(as(other.token)).expect(404);
      await api().post(`/api/v1/me/orders/${order.id}/cancel`).set(as(other.token)).expect(404);

      // Staff see the online order too.
      const staffView = await api()
        .get(`/api/v1/admin/orders?search=${order.orderNo}`)
        .set(as(staff))
        .expect(200);
      expect(staffView.body.data[0]).toMatchObject({
        channel: 'ONLINE',
        status: 'PENDING_PAYMENT',
      });
    });
  });
});
