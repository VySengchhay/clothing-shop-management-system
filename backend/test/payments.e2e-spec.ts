import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AuthProvider, Role } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { BakongMockGateway } from '../src/modules/payments/bakong/bakong-mock.gateway.js';
import { crc16 } from '../src/modules/payments/khqr/khqr.js';
import { PaymentsService } from '../src/modules/payments/payments.service.js';
import { createTestApp } from './helpers/app.js';

const RUN = crypto.randomUUID().slice(0, 8);
let phoneSeq = 0;
const phone = () =>
  `095${((Number.parseInt(RUN, 16) % 9000) + 1000).toString()}${(phoneSeq++).toString().padStart(3, '0')}`;

describe('Bakong KHQR payment, mock mode (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let payments: PaymentsService;
  let mock: BakongMockGateway;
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

  /** A shopper with an order (quantity × variant) waiting for payment. */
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

  const pay = (token: string, orderId: string) =>
    api().post(`/api/v1/me/orders/${orderId}/pay/bakong`).set(as(token));
  const status = (token: string, orderId: string) =>
    api().get(`/api/v1/me/orders/${orderId}/payment`).set(as(token));
  const stockOf = async (id: string) =>
    (await prisma.productVariant.findUniqueOrThrow({ where: { id } })).stockQuantity;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    payments = app.get(PaymentsService);
    mock = app.get(BakongMockGateway);
    staff = await signIn('staff', Role.STAFF);
    categoryId = (
      await prisma.category.create({ data: { name: `E2E ${RUN}`, slug: `e2e-${RUN}-pay` } })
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

  it('shows a valid KHQR for the order total; asking again returns the same QR', async () => {
    const v = await variant('QR Tee', 5, '12.50');
    const { token, order } = await pendingOrder('qr', v, 2);

    const res = await pay(token, order.id).expect(200);
    const qr = res.body.data;
    expect(qr).toMatchObject({
      orderId: order.id,
      orderNo: order.orderNo,
      status: 'PENDING',
      amount: '25.00',
      currency: 'USD',
      mode: 'mock',
      expiresAt: order.expiresAt,
    });
    expect(qr.qr).toContain('540225'); // amount field: $25.00 is written "25", like the official SDK
    expect(qr.qr).toContain(`01${String(order.orderNo.length).padStart(2, '0')}${order.orderNo}`); // bill number
    expect(qr.qr.slice(-4)).toBe(crc16(qr.qr.slice(0, -4))); // checksum valid
    expect(qr.md5).toMatch(/^[0-9a-f]{32}$/);

    const again = await pay(token, order.id).expect(200);
    expect(again.body.data.paymentId).toBe(qr.paymentId);

    const both = await Promise.all([pay(token, order.id), pay(token, order.id)]);
    expect(new Set(both.map((r) => r.body.data.paymentId))).toEqual(new Set([qr.paymentId]));
  });

  it('paid → order PAID with a pickup code, stock taken once, hold released', async () => {
    const v = await variant('Pay Tee', 5);
    const { token, order } = await pendingOrder('payer', v, 2);
    await pay(token, order.id).expect(200);

    const before = await status(token, order.id).expect(200);
    expect(before.body.data).toMatchObject({
      orderStatus: 'PENDING_PAYMENT',
      paymentStatus: 'PENDING',
      pickupCode: null,
    });
    expect(await stockOf(v)).toBe(5); // rule 05: not yet

    const paid = await api()
      .post(`/api/v1/me/orders/${order.id}/payment/mock-pay`)
      .set(as(token))
      .expect(200);
    expect(paid.body.data).toMatchObject({ orderStatus: 'PAID', paymentStatus: 'PAID' });
    expect(paid.body.data.pickupCode).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$/);
    expect(paid.body.data.paidAt).not.toBeNull();

    expect(await stockOf(v)).toBe(3);
    const sale = await prisma.stockMovement.findFirstOrThrow({ where: { orderId: order.id } });
    expect(sale).toMatchObject({ type: 'SALE', quantity: -2, stockAfter: 3 });

    // Checking again (background job, second poll) changes nothing.
    await payments.checkOpenPayments();
    await status(token, order.id).expect(200);
    expect(await stockOf(v)).toBe(3);
    expect(await prisma.stockMovement.count({ where: { orderId: order.id } })).toBe(1);

    // The held units became sold units: 3 left for everyone.
    const page = await api()
      .get(`/api/v1/store/products?search=${encodeURIComponent(`${RUN} Pay Tee`)}`)
      .expect(200);
    expect(page.body.data[0].inStock).toBe(true);
    const mine = await api().get(`/api/v1/me/orders/${order.id}`).set(as(token)).expect(200);
    expect(mine.body.data).toMatchObject({ status: 'PAID', pickupCode: paid.body.data.pickupCode });
    expect(mine.body.data.payments[0]).toMatchObject({
      provider: 'BAKONG',
      status: 'PAID',
      amount: '20.00',
    });

    // A paid order can never be cancelled.
    await api().post(`/api/v1/me/orders/${order.id}/cancel`).set(as(token)).expect(409);
    await pay(token, order.id).expect(409);
  });

  it('the background check confirms a payment without the customer polling', async () => {
    const v = await variant('Background', 3);
    const { token, order } = await pendingOrder('background', v);
    const { md5 } = (await pay(token, order.id).expect(200)).body.data;

    await mock.simulatePaid(md5, {
      fromAccountId: 'x@aclb',
      toAccountId: 'clothing_shop@mock',
      currency: 'USD',
      amount: 10,
    });
    await payments.checkOpenPayments();

    const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row.status).toBe('PAID');
    expect(row.pickupCode).not.toBeNull();
  });

  it('an expired order cannot show a QR; the expiry job makes it official', async () => {
    const v = await variant('Too Late', 3);
    const { token, order } = await pendingOrder('late', v);
    await prisma.order.update({
      where: { id: order.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const res = await pay(token, order.id).expect(409);
    expect(res.body.error.code).toBe('ORDER_EXPIRED');

    expect(await payments.expireOrders()).toBeGreaterThanOrEqual(1);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(
      'EXPIRED',
    );
  });

  it('pays after the hold ended but the item is still there → still PAID', async () => {
    const v = await variant('Late But Ok', 3);
    const { token, order } = await pendingOrder('late-ok', v);
    const { md5, paymentId } = (await pay(token, order.id).expect(200)).body.data;

    await prisma.order.update({
      where: { id: order.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    await payments.expireOrders();
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe(
      'EXPIRED',
    );

    await mock.simulatePaid(md5, {
      fromAccountId: 'x@aclb',
      toAccountId: 'clothing_shop@mock',
      currency: 'USD',
      amount: 10,
    });
    await payments.checkOpenPayments(); // late QRs are still checked during the grace period

    const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row).toMatchObject({ status: 'PAID', issue: null });
    expect(await stockOf(v)).toBe(2);
  });

  it('pays after the hold ended and the item was sold meanwhile → flagged for refund, never oversold', async () => {
    const v = await variant('Late Sold Out', 1);
    const { token, order } = await pendingOrder('late-gone', v);
    const { md5 } = (await pay(token, order.id).expect(200)).body.data;

    await prisma.order.update({
      where: { id: order.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    await payments.expireOrders();
    // Meanwhile the last one is sold at the counter.
    await api()
      .post('/api/v1/admin/pos/sales')
      .set(as(staff))
      .send({
        items: [{ variantId: v, quantity: 1 }],
        payment: { method: 'CASH', cashReceived: 10 },
      })
      .expect(201);

    await mock.simulatePaid(md5, {
      fromAccountId: 'x@aclb',
      toAccountId: 'clothing_shop@mock',
      currency: 'USD',
      amount: 10,
    });
    await payments.checkOpenPayments();

    const row = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { payments: true },
    });
    expect(row).toMatchObject({
      status: 'EXPIRED',
      issue: 'PAID_BUT_OUT_OF_STOCK',
      pickupCode: null,
    });
    expect(row.paidAt).not.toBeNull();
    expect(row.payments[0]!.status).toBe('PAID');
    expect(await stockOf(v)).toBe(0); // not −1
  });

  it('a payment with the wrong amount or to another account does not pay the order', async () => {
    const v = await variant('Mismatch', 3, 30);
    const { token, order } = await pendingOrder('mismatch', v);
    const { md5 } = (await pay(token, order.id).expect(200)).body.data;

    await mock.simulatePaid(md5, {
      fromAccountId: 'x@aclb',
      toAccountId: 'clothing_shop@mock',
      currency: 'USD',
      amount: 3,
    });
    await payments.checkOpenPayments();

    const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row).toMatchObject({
      status: 'PENDING_PAYMENT',
      issue: 'PAYMENT_MISMATCH',
      pickupCode: null,
    });
    expect(await stockOf(v)).toBe(3);
  });

  it("another shopper cannot see or pay someone else's order", async () => {
    const v = await variant('Private', 3);
    const { order } = await pendingOrder('owner', v);
    const stranger = await signIn('stranger');
    await pay(stranger, order.id).expect(404);
    await status(stranger, order.id).expect(404);
    await api()
      .post(`/api/v1/me/orders/${order.id}/payment/mock-pay`)
      .set(as(stranger))
      .expect(404);
  });
});
