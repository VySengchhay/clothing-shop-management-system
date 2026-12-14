import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AuthProvider, Role } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { createTestApp } from './helpers/app.js';

const RUN = crypto.randomUUID().slice(0, 8);
let phoneSeq = 0;
const phone = () =>
  `096${((Number.parseInt(RUN, 16) % 9000) + 1000).toString()}${(phoneSeq++).toString().padStart(3, '0')}`;
const DAY_MS = 24 * 60 * 60 * 1000;

describe('Pickup, issues, receipts and reports (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: string;
  let staff: string;
  let staffName: string;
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
    await prisma.user.update({ where: { email }, data: { role } });
    return (await auth.refresh(refresh.token, {})).session.accessToken;
  }

  async function variant(name: string, stock: number, price: number | string = 10) {
    const res = await api()
      .post('/api/v1/admin/products')
      .set(as(staff))
      .send({
        name: `E2E ${RUN} ${name}`,
        categoryId,
        basePrice: price,
        variants: [{ size: 'M', color: 'Red', initialStock: stock }],
      })
      .expect(201);
    return res.body.data.variants[0].id as string;
  }

  async function pendingOrder(name: string, variantId: string, quantity = 1) {
    const token = await signIn(name);
    await api()
      .put(`/api/v1/me/cart/items/${variantId}`)
      .set(as(token))
      .send({ quantity })
      .expect(200);
    const order = (
      await api().post('/api/v1/me/checkout').set(as(token)).send({ phone: phone() }).expect(201)
    ).body.data;
    return { token, order };
  }

  /** A paid online order (mock Bakong): returns the shopper token, order id and pickup code. */
  async function paidOrder(name: string, variantId: string, quantity = 1) {
    const { token, order } = await pendingOrder(name, variantId, quantity);
    await api().post(`/api/v1/me/orders/${order.id}/pay/bakong`).set(as(token)).expect(200);
    const paid = await api()
      .post(`/api/v1/me/orders/${order.id}/payment/mock-pay`)
      .set(as(token))
      .expect(200);
    return { token, id: order.id as string, code: paid.body.data.pickupCode as string };
  }

  async function posSale(variantId: string, quantity: number, cashReceived: number) {
    const res = await api()
      .post('/api/v1/admin/pos/sales')
      .set(as(staff))
      .send({ items: [{ variantId, quantity }], payment: { method: 'CASH', cashReceived } })
      .expect(201);
    return res.body.data.id as string;
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    admin = await signIn('admin', Role.ADMIN);
    staff = await signIn('staff', Role.STAFF);
    staffName = `E2E ${RUN} staff`;
    categoryId = (
      await prisma.category.create({ data: { name: `E2E ${RUN}`, slug: `e2e-${RUN}-pickup` } })
    ).id;
  });

  afterAll(async () => {
    const ours = { name: { startsWith: `E2E ${RUN}` } };
    const orders = await prisma.order.findMany({
      where: { OR: [{ customer: ours }, { createdBy: ours }] },
      select: { id: true },
    });
    const ids = orders.map((o) => o.id);
    await prisma.stockMovement.deleteMany({ where: { orderId: { in: ids } } });
    await prisma.order.deleteMany({ where: { id: { in: ids } } });
    await prisma.product.deleteMany({ where: { categoryId } });
    await prisma.category.delete({ where: { id: categoryId } });
    await prisma.customer.deleteMany({ where: ours });
    await prisma.auditLog.deleteMany({
      where: { OR: [{ user: ours }, { entityId: { in: ids } }] },
    });
    await prisma.user.deleteMany({ where: ours });
    await app.close();
  });

  describe('pickup', () => {
    it('paid → ready → code checked → picked up, once', async () => {
      const v = await variant('Pickup Tee', 5);
      const { token, id, code } = await paidOrder('pickup', v);

      const counts = (await api().get('/api/v1/admin/orders/counts').set(as(staff)).expect(200))
        .body.data;
      expect(counts.toPrepare).toBeGreaterThanOrEqual(1);

      const detail = (await api().get(`/api/v1/admin/orders/${id}`).set(as(staff)).expect(200)).body
        .data;
      expect(detail).toMatchObject({ status: 'PAID', issue: null, pickupOverdue: false });
      expect(Date.parse(detail.pickupDueAt) - Date.parse(detail.paidAt)).toBe(7 * DAY_MS);

      // The shopper sees the deadline too, but not staff-only fields.
      const mine = (await api().get(`/api/v1/me/orders/${id}`).set(as(token)).expect(200)).body
        .data;
      expect(mine.pickupDueAt).toBe(detail.pickupDueAt);
      expect(mine).not.toHaveProperty('issue');
      expect(mine).not.toHaveProperty('pickedUpBy');

      const ready = await api().post(`/api/v1/admin/orders/${id}/ready`).set(as(staff)).expect(200);
      expect(ready.body.data.status).toBe('READY_FOR_PICKUP');
      expect(ready.body.data.readyAt).not.toBeNull();
      await api().post(`/api/v1/admin/orders/${id}/ready`).set(as(staff)).expect(200); // again: fine

      // Staff type the code however the customer reads it out.
      const typed = `${code.slice(0, 3).toLowerCase()}-${code.slice(3)}`;
      const found = await api()
        .get(`/api/v1/admin/orders/pickup/${typed}`)
        .set(as(staff))
        .expect(200);
      expect(found.body.data.id).toBe(id);

      const done = await api()
        .post('/api/v1/admin/orders/pickup')
        .set(as(staff))
        .send({ code: typed })
        .expect(200);
      expect(done.body.data).toMatchObject({ status: 'PICKED_UP', pickupDueAt: null });
      expect(done.body.data.pickedUpBy.name).toBe(staffName);
      expect(done.body.data.pickedUpAt).not.toBeNull();

      const twice = await api()
        .post('/api/v1/admin/orders/pickup')
        .set(as(staff))
        .send({ code })
        .expect(409);
      expect(twice.body.error.code).toBe('ALREADY_PICKED_UP');
      expect(twice.body.error.details.pickedUpBy).toBe(staffName);

      await api().post(`/api/v1/admin/orders/${id}/ready`).set(as(staff)).expect(409);
      expect(await prisma.auditLog.count({ where: { entityId: id, action: 'order.pickup' } })).toBe(
        1,
      );

      const history = (
        await api().get(`/api/v1/admin/orders/${id}/history`).set(as(staff)).expect(200)
      ).body.data;
      expect(history.map((h: { action: string }) => h.action)).toEqual([
        'order.checkout',
        'order.paid',
        'order.ready',
        'order.pickup',
      ]);
      expect(history[3].user.name).toBe(staffName);
      expect(history[1].user).toBeNull(); // confirmed by the system (payment check)
      await api()
        .get('/api/v1/admin/orders/00000000-0000-7000-8000-000000000000/history')
        .set(as(staff))
        .expect(404);
    });

    it('a customer who arrives before the order was marked ready can still collect it', async () => {
      const v = await variant('Early Bird', 5);
      const { code } = await paidOrder('early', v);
      const res = await api()
        .post('/api/v1/admin/orders/pickup')
        .set(as(staff))
        .send({ code })
        .expect(200);
      expect(res.body.data.status).toBe('PICKED_UP');
    });

    it('unknown codes, unpaid orders and POS sales cannot be handed over / marked ready', async () => {
      const wrong = await api()
        .post('/api/v1/admin/orders/pickup')
        .set(as(staff))
        .send({ code: 'ZZZZZZ' })
        .expect(404);
      expect(wrong.body.error.code).toBe('PICKUP_CODE_NOT_FOUND');
      await api()
        .post('/api/v1/admin/orders/pickup')
        .set(as(staff))
        .send({ code: '!!' })
        .expect(400);

      const v = await variant('Not Yet', 5);
      const { order } = await pendingOrder('unpaid', v);
      const notPaid = await api()
        .post(`/api/v1/admin/orders/${order.id}/ready`)
        .set(as(staff))
        .expect(409);
      expect(notPaid.body.error.code).toBe('INVALID_ORDER_STATUS');

      const pos = await posSale(v, 1, 10);
      await api().post(`/api/v1/admin/orders/${pos}/ready`).set(as(staff)).expect(409);

      const shopper = await signIn('nosy');
      await api()
        .post('/api/v1/admin/orders/pickup')
        .set(as(shopper))
        .send({ code: 'ABCDEF' })
        .expect(403);
    });

    it('not collected after 7 days → overdue (filter + badge)', async () => {
      const v = await variant('Forgotten', 5);
      const { id } = await paidOrder('forgetful', v);
      await prisma.order.update({
        where: { id },
        data: { paidAt: new Date(Date.now() - 8 * DAY_MS) },
      });

      const list = await api()
        .get('/api/v1/admin/orders?overdue=true&limit=100')
        .set(as(staff))
        .expect(200);
      const row = list.body.data.find((o: { id: string }) => o.id === id);
      expect(row).toMatchObject({ pickupOverdue: true });
      expect(list.body.data.every((o: { pickupOverdue: boolean }) => o.pickupOverdue)).toBe(true);

      const counts = (await api().get('/api/v1/admin/orders/counts').set(as(staff)).expect(200))
        .body.data;
      expect(counts.overdue).toBeGreaterThanOrEqual(1);
    });
  });

  describe('issues', () => {
    it('staff see issues; an admin resolves one with a note that is kept in the audit log', async () => {
      const v = await variant('Refund Me', 5);
      const { token, order } = await pendingOrder('refund', v);
      await prisma.order.update({
        where: { id: order.id },
        data: { status: 'EXPIRED', issue: 'PAID_BUT_OUT_OF_STOCK', paidAt: new Date() },
      });

      const list = await api()
        .get('/api/v1/admin/orders?issue=ANY&limit=100')
        .set(as(staff))
        .expect(200);
      expect(list.body.data.some((o: { id: string }) => o.id === order.id)).toBe(true);
      expect(list.body.data.every((o: { issue: string | null }) => o.issue !== null)).toBe(true);
      const mismatch = await api()
        .get('/api/v1/admin/orders?issue=PAYMENT_MISMATCH&limit=100')
        .set(as(staff))
        .expect(200);
      expect(mismatch.body.data.some((o: { id: string }) => o.id === order.id)).toBe(false);
      await api().get('/api/v1/admin/orders?issue=SOMETHING').set(as(staff)).expect(400);

      const mine = (await api().get('/api/v1/me/orders').set(as(token)).expect(200)).body.data[0];
      expect(mine).not.toHaveProperty('issue');

      const url = `/api/v1/admin/orders/${order.id}/resolve-issue`;
      await api().post(url).set(as(staff)).send({ note: 'Refunded' }).expect(403);
      await api().post(url).set(as(admin)).send({ note: '' }).expect(400);
      const resolved = await api()
        .post(url)
        .set(as(admin))
        .send({ note: 'Refunded $10.00 by Bakong' })
        .expect(200);
      expect(resolved.body.data.issue).toBeNull();

      const audit = await prisma.auditLog.findFirstOrThrow({
        where: { entityId: order.id, action: 'order.issue_resolved' },
      });
      expect(audit.after).toMatchObject({ issue: null, note: 'Refunded $10.00 by Bakong' });
      expect(audit.before).toMatchObject({ issue: 'PAID_BUT_OUT_OF_STOCK' });

      const again = await api().post(url).set(as(admin)).send({ note: 'Again' }).expect(409);
      expect(again.body.error.code).toBe('NO_ISSUE');
    });
  });

  describe('receipts', () => {
    it('a POS receipt shows the shop, items, cash, change and cashier', async () => {
      const v = await variant('Receipt Tee', 5, '12.50');
      const id = await posSale(v, 2, 30);
      const receipt = (
        await api().get(`/api/v1/admin/orders/${id}/receipt`).set(as(staff)).expect(200)
      ).body.data;

      expect(receipt).toMatchObject({
        shop: { name: 'Clothing Shop' },
        channel: 'POS',
        cashier: staffName,
        itemCount: 2,
        subtotal: '25.00',
        total: '25.00',
        currency: 'USD',
        payment: {
          method: 'CASH',
          label: 'Cash',
          amount: '25.00',
          cashReceived: '30.00',
          change: '5.00',
        },
        footer: 'Thank you for shopping with us!',
      });
      expect(receipt.items).toEqual([
        {
          name: `E2E ${RUN} Receipt Tee`,
          variant: 'M / Red',
          sku: expect.any(String),
          quantity: 2,
          unitPrice: '12.50',
          listPrice: null,
          lineTotal: '25.00',
        },
      ]);
      expect(receipt.savings).toBe('0.00');
      expect(receipt.paidAtLocal).toMatch(/^\d{2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}$/);
    });

    it('a shopper gets the receipt of their own paid order only', async () => {
      const v = await variant('Online Receipt', 5);
      const { token, id, code } = await paidOrder('receipt', v);
      const receipt = (
        await api().get(`/api/v1/me/orders/${id}/receipt`).set(as(token)).expect(200)
      ).body.data;
      expect(receipt).toMatchObject({
        channel: 'ONLINE',
        pickupCode: code,
        payment: { method: 'BAKONG', label: 'Bakong KHQR', change: null },
      });
      expect(receipt).not.toHaveProperty('cashier');

      const stranger = await signIn('receipt-stranger');
      await api().get(`/api/v1/me/orders/${id}/receipt`).set(as(stranger)).expect(404);

      const { token: t2, order } = await pendingOrder('receipt-unpaid', v);
      const unpaid = await api()
        .get(`/api/v1/me/orders/${order.id}/receipt`)
        .set(as(t2))
        .expect(409);
      expect(unpaid.body.error.code).toBe('ORDER_NOT_PAID');
    });
  });

  describe('reports', () => {
    // A quiet range far in the past, so other tests' sales do not change the numbers.
    const FROM = '2019-03-14';
    const TO = '2019-03-16';

    beforeAll(async () => {
      const shirt = await variant('Report Shirt', 50, 10);
      const jeans = await variant('Report Jeans', 50, '25.50');
      const at = (iso: string) => new Date(iso);

      // 15 Mar 10:00 local: POS 3 shirts ($30) + online 1 jeans ($25.50).
      const pos1 = await posSale(shirt, 3, 30);
      const online = await paidOrder('report-buyer', jeans);
      // 16 Mar 00:30 local (= 15 Mar 17:30 UTC): POS 1 jeans + 1 shirt... as two lines? one sale each.
      const pos2 = await posSale(jeans, 1, 30);
      // Not a sale: paid but given back (out of stock), in the range.
      const refunded = await pendingOrder('report-refund', shirt, 5);

      await prisma.order.update({
        where: { id: pos1 },
        data: { paidAt: at('2019-03-15T03:00:00Z') },
      });
      await prisma.order.update({
        where: { id: online.id },
        data: { paidAt: at('2019-03-15T03:00:00Z') },
      });
      await prisma.order.update({
        where: { id: pos2 },
        data: { paidAt: at('2019-03-15T17:30:00Z') },
      });
      await prisma.order.update({
        where: { id: refunded.order.id },
        data: {
          status: 'EXPIRED',
          issue: 'PAID_BUT_OUT_OF_STOCK',
          paidAt: at('2019-03-15T03:00:00Z'),
        },
      });
    });

    it('sales per local day, with channel and payment method totals', async () => {
      const report = (
        await api()
          .get(`/api/v1/admin/reports/sales?from=${FROM}&to=${TO}`)
          .set(as(admin))
          .expect(200)
      ).body.data;

      expect(report).toMatchObject({
        from: FROM,
        to: TO,
        timeZone: 'Asia/Phnom_Penh',
        totals: { orders: 3, items: 5, revenue: '81.00', averageOrder: '27.00' },
        byChannel: {
          POS: { orders: 2, revenue: '55.50' },
          ONLINE: { orders: 1, revenue: '25.50' },
        },
        byPaymentMethod: {
          CASH: { orders: 2, revenue: '55.50' },
          BAKONG: { orders: 1, revenue: '25.50' },
        },
      });
      expect(report.days).toEqual([
        {
          day: '2019-03-14',
          orders: 0,
          items: 0,
          revenue: '0.00',
          byChannel: { POS: '0.00', ONLINE: '0.00' },
        },
        {
          day: '2019-03-15',
          orders: 2,
          items: 4,
          revenue: '55.50',
          byChannel: { POS: '30.00', ONLINE: '25.50' },
        },
        // 17:30 UTC on the 15th is already the 16th in Phnom Penh.
        {
          day: '2019-03-16',
          orders: 1,
          items: 1,
          revenue: '25.50',
          byChannel: { POS: '25.50', ONLINE: '0.00' },
        },
      ]);
    });

    it('top products by units or by revenue', async () => {
      const byQty = (
        await api()
          .get(`/api/v1/admin/reports/top-products?from=${FROM}&to=${TO}`)
          .set(as(admin))
          .expect(200)
      ).body.data.products;
      expect(byQty.map((p: { name: string; quantity: number }) => [p.name, p.quantity])).toEqual([
        [`E2E ${RUN} Report Shirt`, 3],
        [`E2E ${RUN} Report Jeans`, 2],
      ]);
      expect(byQty[0]).toMatchObject({
        rank: 1,
        revenue: '30.00',
        orders: 1,
        category: `E2E ${RUN}`,
      });

      const byRevenue = (
        await api()
          .get(`/api/v1/admin/reports/top-products?from=${FROM}&to=${TO}&sortBy=revenue&limit=1`)
          .set(as(admin))
          .expect(200)
      ).body.data.products;
      expect(byRevenue).toHaveLength(1);
      expect(byRevenue[0]).toMatchObject({ name: `E2E ${RUN} Report Jeans`, revenue: '51.00' });
    });

    it('inventory report: overall and per category', async () => {
      const report = (await api().get('/api/v1/admin/reports/inventory').set(as(staff)).expect(200))
        .body.data;
      expect(report).toHaveProperty('units');
      const ours = report.categories.find(
        (c: { categoryId: string }) => c.categoryId === categoryId,
      );
      expect(ours.products).toBeGreaterThanOrEqual(2);
      expect(ours.units).toBeGreaterThan(0);
      expect(ours.retailValue).toMatch(/^\d+\.\d{2}$/);
    });

    it('sales reports are for admins; bad ranges are refused', async () => {
      await api().get('/api/v1/admin/reports/sales').set(as(staff)).expect(403);
      await api().get('/api/v1/admin/reports/top-products').set(as(staff)).expect(403);

      const reversed = await api()
        .get('/api/v1/admin/reports/sales?from=2019-03-16&to=2019-03-14')
        .set(as(admin))
        .expect(400);
      expect(reversed.body.error.code).toBe('INVALID_RANGE');
      await api()
        .get('/api/v1/admin/reports/sales?from=2017-01-01&to=2019-01-01')
        .set(as(admin))
        .expect(400);
      await api().get('/api/v1/admin/reports/sales?from=yesterday').set(as(admin)).expect(400);

      const defaults = (await api().get('/api/v1/admin/reports/sales').set(as(admin)).expect(200))
        .body.data;
      expect(defaults.days).toHaveLength(30);
    });
  });
});
