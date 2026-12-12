import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AuthProvider, OrderStatus, Role } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { createTestApp } from './helpers/app.js';

const RUN = crypto.randomUUID().slice(0, 8);
/** A unique Cambodian number per test run: 097 + 7 digits. */
let phoneSeq = 0;
const phone = () =>
  `097${((Number.parseInt(RUN, 16) % 9000) + 1000).toString()}${(phoneSeq++).toString().padStart(3, '0')}`;

describe('Customers (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let staff: string;
  let admin: string;

  const api = () => request(app.getHttpServer());
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });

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

  async function order(
    customerId: string,
    total: number,
    status: OrderStatus = OrderStatus.PICKED_UP,
  ) {
    await prisma.order.create({
      data: {
        orderNo: `E2E-${RUN}-${crypto.randomUUID().slice(0, 6)}`,
        channel: 'POS',
        status,
        customerId,
        subtotal: total,
        total,
      },
    });
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    staff = (await signIn('staff', Role.STAFF)).token;
    admin = (await signIn('admin', Role.ADMIN)).token;
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { orderNo: { startsWith: `E2E-${RUN}` } } });
    await prisma.customer.deleteMany({ where: { name: { startsWith: `E2E ${RUN}` } } });
    await prisma.auditLog.deleteMany({ where: { user: { name: { startsWith: `E2E ${RUN}` } } } });
    await prisma.user.deleteMany({ where: { name: { startsWith: `E2E ${RUN}` } } });
    await app.close();
  });

  it('adds a walk-in customer with only a name, or with a phone in any format', async () => {
    const nameOnly = await api()
      .post('/api/v1/admin/customers')
      .set(as(staff))
      .send({ name: `E2E ${RUN} Dara` })
      .expect(201);
    expect(nameOnly.body.data).toMatchObject({
      phone: null,
      type: 'WALK_IN',
      orderCount: 0,
      totalSpent: '0.00',
    });

    const p = phone();
    const spaced = `${p.slice(0, 3)} ${p.slice(3, 6)} ${p.slice(6)}`;
    const res = await api()
      .post('/api/v1/admin/customers')
      .set(as(staff))
      .send({ name: `E2E ${RUN} Sokha`, phone: spaced, email: 'Sokha@Example.com' })
      .expect(201);
    expect(res.body.data).toMatchObject({
      phone: `+855${p.slice(1)}`,
      phoneDisplay: spaced,
      email: 'sokha@example.com',
    });

    const bad = await api()
      .post('/api/v1/admin/customers')
      .set(as(staff))
      .send({ name: 'x', phone: '12' })
      .expect(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('one phone number belongs to one customer, whatever the format', async () => {
    const p = phone();
    await api()
      .post('/api/v1/admin/customers')
      .set(as(staff))
      .send({ name: `E2E ${RUN} First`, phone: p })
      .expect(201);
    const res = await api()
      .post('/api/v1/admin/customers')
      .set(as(staff))
      .send({ name: `E2E ${RUN} Second`, phone: `+855 ${p.slice(1)}` })
      .expect(409);
    expect(res.body.error.code).toBe('PHONE_IN_USE');
  });

  it('POS lookup finds a customer by phone in any format; 404 for a new number', async () => {
    const p = phone();
    const created = await api()
      .post('/api/v1/admin/customers')
      .set(as(staff))
      .send({ name: `E2E ${RUN} Lookup`, phone: p })
      .expect(201);
    const found = await api()
      .get(`/api/v1/admin/customers/lookup?phone=${encodeURIComponent(`+855-${p.slice(1)}`)}`)
      .set(as(staff))
      .expect(200);
    expect(found.body.data.id).toBe(created.body.data.id);
    await api().get(`/api/v1/admin/customers/lookup?phone=${phone()}`).set(as(staff)).expect(404);
  });

  it('search by name, email, or part of a phone typed the local way', async () => {
    const p = phone();
    const created = await api()
      .post('/api/v1/admin/customers')
      .set(as(staff))
      .send({ name: `E2E ${RUN} Searchable`, phone: p, email: `find-${RUN}@example.com` })
      .expect(201);
    const id = created.body.data.id;

    for (const search of [
      `${RUN} searchable`,
      `find-${RUN}`,
      p.slice(0, 7),
      `${p.slice(0, 3)} ${p.slice(3, 6)}`,
    ]) {
      const res = await api()
        .get(`/api/v1/admin/customers?search=${encodeURIComponent(search)}&limit=100`)
        .set(as(staff))
        .expect(200);
      expect(res.body.data.map((c: { id: string }) => c.id)).toContain(id);
    }
  });

  it('shows order count and total spent from paid orders only, with recent orders', async () => {
    const created = await api()
      .post('/api/v1/admin/customers')
      .set(as(staff))
      .send({ name: `E2E ${RUN} Buyer` })
      .expect(201);
    const id = created.body.data.id;
    await order(id, 20);
    await order(id, 15.5, OrderStatus.PAID);
    await order(id, 99, OrderStatus.EXPIRED); // never paid: does not count

    const res = await api().get(`/api/v1/admin/customers/${id}`).set(as(staff)).expect(200);
    expect(res.body.data).toMatchObject({ orderCount: 2, totalSpent: '35.50' });
    expect(res.body.data.lastOrderAt).not.toBeNull();
    expect(res.body.data.recentOrders).toHaveLength(3);
  });

  it('top spenders: biggest total first, only customers who bought', async () => {
    const big = (
      await api()
        .post('/api/v1/admin/customers')
        .set(as(staff))
        .send({ name: `E2E ${RUN} Top Big` })
        .expect(201)
    ).body.data.id;
    const small = (
      await api()
        .post('/api/v1/admin/customers')
        .set(as(staff))
        .send({ name: `E2E ${RUN} Top Small` })
        .expect(201)
    ).body.data.id;
    const none = (
      await api()
        .post('/api/v1/admin/customers')
        .set(as(staff))
        .send({ name: `E2E ${RUN} Top None` })
        .expect(201)
    ).body.data.id;
    await order(big, 500);
    await order(small, 5);

    const res = await api()
      .get(`/api/v1/admin/customers?sort=top_spenders&search=${encodeURIComponent(`${RUN} Top`)}`)
      .set(as(staff))
      .expect(200);
    expect(res.body.data.map((c: { id: string }) => c.id)).toEqual([big, small]);
    expect(res.body.meta.total).toBe(2);
    expect(res.body.data.map((c: { id: string }) => c.id)).not.toContain(none);
  });

  it('a customer with orders cannot be deleted; delete is admin only', async () => {
    const withOrder = (
      await api()
        .post('/api/v1/admin/customers')
        .set(as(staff))
        .send({ name: `E2E ${RUN} Keep` })
        .expect(201)
    ).body.data.id;
    await order(withOrder, 10);
    await api().delete(`/api/v1/admin/customers/${withOrder}`).set(as(staff)).expect(403);
    const res = await api()
      .delete(`/api/v1/admin/customers/${withOrder}`)
      .set(as(admin))
      .expect(409);
    expect(res.body.error.code).toBe('CUSTOMER_HAS_ORDERS');

    const empty = (
      await api()
        .post('/api/v1/admin/customers')
        .set(as(staff))
        .send({ name: `E2E ${RUN} Gone` })
        .expect(201)
    ).body.data.id;
    await api().delete(`/api/v1/admin/customers/${empty}`).set(as(admin)).expect(204);
  });

  it('a shopper gets a customer record on first use and can set a pickup phone', async () => {
    const shopper = await signIn('shopper', Role.CUSTOMER);

    const first = await api().get('/api/v1/me/customer').set(as(shopper.token)).expect(200);
    expect(first.body.data).toMatchObject({
      name: `E2E ${RUN} shopper`,
      email: `e2e-${RUN}-shopper@example.com`,
      type: 'ONLINE',
      phone: null,
    });
    expect(first.body.data.note).toBeUndefined();

    const p = phone();
    const updated = await api()
      .patch('/api/v1/me/customer')
      .set(as(shopper.token))
      .send({ phone: p })
      .expect(200);
    expect(updated.body.data.phone).toBe(`+855${p.slice(1)}`);
    expect(await prisma.customer.count({ where: { userId: shopper.id } })).toBe(1);

    // Customers cannot use the staff endpoints.
    await api().get('/api/v1/admin/customers').set(as(shopper.token)).expect(403);
  });

  it("a shopper cannot claim a phone that is already another customer's", async () => {
    const p = phone();
    await api()
      .post('/api/v1/admin/customers')
      .set(as(staff))
      .send({ name: `E2E ${RUN} Owner`, phone: p })
      .expect(201);
    const shopper = await signIn('claimer', Role.CUSTOMER);
    const res = await api()
      .patch('/api/v1/me/customer')
      .set(as(shopper.token))
      .send({ phone: p })
      .expect(409);
    expect(res.body.error.code).toBe('PHONE_IN_USE');
  });

  it('ensureForUser is safe when two requests create the record at the same time', async () => {
    const shopper = await signIn('twice', Role.CUSTOMER);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => api().get('/api/v1/me/customer').set(as(shopper.token))),
    );
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(await prisma.customer.count({ where: { userId: shopper.id } })).toBe(1);
  });
});
