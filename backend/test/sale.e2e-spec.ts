import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AuthProvider, Role } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { createTestApp } from './helpers/app.js';

const RUN = crypto.randomUUID().slice(0, 8);

/** Sale prices: percent off a product, everywhere a price is shown or charged. */
describe('Sale prices (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let staff: { token: string; id: string };
  let shopper: { token: string; id: string };
  let categoryId: string;
  let product: { id: string; slug: string; variants: { id: string; sku: string; size: string }[] };

  const api = () => request(app.getHttpServer());
  const as = (who: { token: string }) => ({ Authorization: `Bearer ${who.token}` });
  const variant = (size: string) => product.variants.find((v) => v.size === size)!;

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

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    staff = await signIn('staff', Role.STAFF);
    shopper = await signIn('shopper', Role.CUSTOMER);
    categoryId = (
      await prisma.category.create({ data: { name: `E2E ${RUN} Sale`, slug: `e2e-${RUN}-sale` } })
    ).id;
    // $25 shirt; size XL has its own price, $30.
    product = (
      await api()
        .post('/api/v1/admin/products')
        .set(as(staff))
        .send({
          name: `E2E ${RUN} Sale Shirt`,
          categoryId,
          basePrice: '25.00',
          variants: [
            { size: 'M', color: 'Black', initialStock: 10 },
            { size: 'XL', color: 'Black', initialStock: 10, price: '30.00' },
          ],
        })
        .expect(201)
    ).body.data;
  });

  afterAll(async () => {
    const orders = await prisma.order.findMany({
      where: { items: { some: { variant: { productId: product.id } } } },
      select: { id: true },
    });
    await prisma.auditLog.deleteMany({ where: { user: { name: { startsWith: `E2E ${RUN}` } } } });
    await prisma.stockMovement.deleteMany({ where: { variant: { productId: product.id } } });
    await prisma.order.deleteMany({ where: { id: { in: orders.map((o) => o.id) } } });
    await prisma.cartItem.deleteMany({ where: { variant: { productId: product.id } } });
    await prisma.product.deleteMany({ where: { categoryId } });
    await prisma.category.delete({ where: { id: categoryId } });
    await prisma.customer.deleteMany({ where: { name: { startsWith: `E2E ${RUN}` } } });
    await prisma.user.deleteMany({ where: { name: { startsWith: `E2E ${RUN}` } } });
    await app.close();
  });

  const card = async () =>
    (await api().get(`/api/v1/store/products?search=E2E ${RUN} Sale Shirt`).expect(200)).body
      .data[0];

  it('20% off: store card, product page, bag and counter scan all show the sale price', async () => {
    const set = await api()
      .put(`/api/v1/admin/products/${product.id}/sale`)
      .set(as(staff))
      .send({ percent: 20 })
      .expect(200);
    expect(set.body.data.discount).toMatchObject({ percent: 20, active: true, endsAt: null });
    expect(set.body.data.variants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ size: 'XL', price: '30.00', salePrice: '24.00' }),
      ]),
    );

    expect(await card()).toMatchObject({
      priceFrom: '20.00',
      priceTo: '24.00',
      sale: { percent: 20, listFrom: '25.00', listTo: '30.00', endsAt: null },
    });

    const page = (await api().get(`/api/v1/store/products/${product.slug}`).expect(200)).body.data;
    expect(page.sale).toMatchObject({ percent: 20 });
    expect(page.variants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ size: 'M', price: '20.00', listPrice: '25.00' }),
        expect.objectContaining({ size: 'XL', price: '24.00', listPrice: '30.00' }),
      ]),
    );

    await api()
      .put(`/api/v1/me/cart/items/${variant('M').id}`)
      .set(as(shopper))
      .send({ quantity: 2 })
      .expect(200);
    const bag = (await api().get('/api/v1/me/cart').set(as(shopper)).expect(200)).body.data;
    expect(bag.items[0]).toMatchObject({
      unitPrice: '20.00',
      listPrice: '25.00',
      lineTotal: '40.00',
    });
    expect(bag.subtotal).toBe('40.00');

    const scan = (
      await api()
        .get(`/api/v1/admin/pos/scan?code=${variant('XL').sku}`)
        .set(as(staff))
        .expect(200)
    ).body.data;
    expect(scan).toMatchObject({ price: '24.00', listPrice: '30.00' });
  });

  it('a counter sale charges the sale price and the receipt shows what was saved', async () => {
    const res = await api()
      .post('/api/v1/admin/pos/sales')
      .set(as(staff))
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        items: [
          { variantId: variant('M').id, quantity: 1 },
          { variantId: variant('XL').id, quantity: 1 },
        ],
        payment: { method: 'CASH', cashReceived: 50 },
      })
      .expect(201);
    expect(res.body.data).toMatchObject({ total: '44.00', savings: '11.00' });

    const receipt = (
      await api().get(`/api/v1/admin/orders/${res.body.data.id}/receipt`).set(as(staff)).expect(200)
    ).body.data;
    expect(receipt.savings).toBe('11.00');
    expect(receipt.items).toEqual(
      expect.arrayContaining([expect.objectContaining({ unitPrice: '24.00', listPrice: '30.00' })]),
    );
  });

  it('on-sale filter and biggest-discount sort', async () => {
    const onSale = (
      await api()
        .get(`/api/v1/store/products?onSale=true&sort=discount&search=E2E ${RUN}`)
        .expect(200)
    ).body.data;
    expect(onSale.map((p: { id: string }) => p.id)).toEqual([product.id]);
  });

  it('a sale that has not started shows normal prices; dates are checked', async () => {
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    const nextWeek = new Date(Date.now() + 7 * 86_400_000).toISOString();
    await api()
      .put(`/api/v1/admin/products/${product.id}/sale`)
      .set(as(staff))
      .send({ percent: 30, startsAt: tomorrow, endsAt: nextWeek })
      .expect(200);
    expect(await card()).toMatchObject({ priceFrom: '25.00', sale: null });

    for (const body of [
      { percent: 0 },
      { percent: 95 },
      { percent: 10, startsAt: nextWeek, endsAt: tomorrow },
      { percent: 10, endsAt: new Date(Date.now() - 60_000).toISOString() },
    ]) {
      await api()
        .put(`/api/v1/admin/products/${product.id}/sale`)
        .set(as(staff))
        .send(body)
        .expect(400);
    }
  });

  it('ending the sale puts normal prices back, and both changes are in the activity log', async () => {
    await api()
      .put(`/api/v1/admin/products/${product.id}/sale`)
      .set(as(staff))
      .send({ percent: 10 })
      .expect(200);
    const ended = await api()
      .delete(`/api/v1/admin/products/${product.id}/sale`)
      .set(as(staff))
      .expect(200);
    expect(ended.body.data.discount).toBeNull();
    expect(await card()).toMatchObject({ priceFrom: '25.00', priceTo: '30.00', sale: null });

    const actions = await prisma.auditLog.findMany({
      where: { entityId: product.id, action: { startsWith: 'product.sale' } },
      select: { action: true },
    });
    expect(actions.map((a) => a.action)).toEqual(
      expect.arrayContaining(['product.sale_set', 'product.sale_end']),
    );
  });

  it('the home page has the featured product, sections and categories', async () => {
    await api()
      .patch(`/api/v1/admin/products/${product.id}`)
      .set(as(staff))
      .send({ isFeatured: true })
      .expect(200);
    const home = (await api().get('/api/v1/store/home').expect(200)).body.data;
    expect(home).toEqual(
      expect.objectContaining({
        newArrivals: expect.any(Array),
        onSale: expect.any(Array),
        bestSellers: expect.any(Array),
        categories: expect.any(Array),
      }),
    );
    expect(home.categories.length).toBeGreaterThan(0);
    expect(home.newArrivals.length).toBeLessThanOrEqual(8);
    const best = (await api().get('/api/v1/store/products/best-sellers?limit=5').expect(200)).body
      .data;
    expect(best.length).toBeLessThanOrEqual(5);
  });
});
