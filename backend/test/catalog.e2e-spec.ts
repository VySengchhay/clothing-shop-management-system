import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AuthProvider, Role } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { createTestApp } from './helpers/app.js';

const RUN = crypto.randomUUID().slice(0, 8);

describe('Catalog: categories, products, variants (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: string;
  let staff: string;
  let customer: string;
  let parentId: string;
  let childId: string;
  let childSlug: string;

  const api = () => request(app.getHttpServer());
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });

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
    await prisma.user.update({ where: { email }, data: { role } });
    return (await auth.refresh(refresh.token, {})).session.accessToken;
  }

  function createProduct(body: Record<string, unknown>) {
    return api()
      .post('/api/v1/admin/products')
      .set(as(admin))
      .send({ categoryId: childId, ...body });
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    admin = await tokenFor('admin', Role.ADMIN);
    staff = await tokenFor('staff', Role.STAFF);
    customer = await tokenFor('customer', Role.CUSTOMER);

    const parent = await api()
      .post('/api/v1/admin/categories')
      .set(as(admin))
      .send({ name: `E2E ${RUN} Clothes` })
      .expect(201);
    parentId = parent.body.data.id;
    const child = await api()
      .post('/api/v1/admin/categories')
      .set(as(admin))
      .send({ name: `E2E ${RUN} Tees`, parentId })
      .expect(201);
    childId = child.body.data.id;
    childSlug = child.body.data.slug;
  });

  afterAll(async () => {
    const categories = { OR: [{ id: childId }, { id: parentId }] };
    const productIds = (
      await prisma.product.findMany({ where: { category: categories }, select: { id: true } })
    ).map((p) => p.id);
    await prisma.orderItem.deleteMany({ where: { variant: { productId: { in: productIds } } } });
    await prisma.order.deleteMany({ where: { orderNo: { startsWith: `E2E-${RUN}` } } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.category.deleteMany({ where: { id: childId } });
    await prisma.category.deleteMany({ where: { id: parentId } });
    await prisma.auditLog.deleteMany({ where: { user: { name: { startsWith: `E2E ${RUN}` } } } });
    await prisma.user.deleteMany({ where: { name: { startsWith: `E2E ${RUN}` } } });
    await app.close();
  });

  describe('categories', () => {
    it('generates a slug and shows the tree in the store', async () => {
      expect(childSlug).toBe(`e2e-${RUN}-tees`);
      const tree = await api().get('/api/v1/store/categories').expect(200);
      const parent = tree.body.data.find((c: { id: string }) => c.id === parentId);
      expect(parent.children.map((c: { id: string }) => c.id)).toEqual([childId]);
    });

    it('allows only two levels and no duplicate slugs', async () => {
      const deep = await api()
        .post('/api/v1/admin/categories')
        .set(as(admin))
        .send({ name: 'Too deep', parentId: childId })
        .expect(400);
      expect(deep.body.error.code).toBe('INVALID_PARENT');

      const dup = await api()
        .post('/api/v1/admin/categories')
        .set(as(admin))
        .send({ name: 'Dup', slug: childSlug })
        .expect(409);
      expect(dup.body.error).toMatchObject({ code: 'DUPLICATE', details: { field: 'slug' } });
    });

    it('staff can read categories but not change them', async () => {
      await api().get('/api/v1/admin/categories').set(as(staff)).expect(200);
      await api().post('/api/v1/admin/categories').set(as(staff)).send({ name: 'x' }).expect(403);
      await api().get('/api/v1/admin/categories').set(as(customer)).expect(403);
    });

    it('refuses to delete a category that has products', async () => {
      await createProduct({ name: `Keeper ${RUN}`, basePrice: 5 }).expect(201);
      const res = await api()
        .delete(`/api/v1/admin/categories/${childId}`)
        .set(as(admin))
        .expect(409);
      expect(res.body.error.code).toBe('CATEGORY_NOT_EMPTY');
    });
  });

  describe('products', () => {
    it('TC03: creates "T-shirt, $10, stock 20" with generated SKUs and opening stock', async () => {
      const res = await createProduct({
        name: `E2E ${RUN} T-shirt`,
        basePrice: 10,
        variants: [
          { size: 'm', color: ' black ', initialStock: 20 },
          { size: 'L', color: 'Black', initialStock: 20 },
          { size: 'XXL', color: 'Black', price: '12.50' },
        ],
      }).expect(201);

      const product = res.body.data;
      expect(product).toMatchObject({ basePrice: '10.00', totalStock: 40, isActive: true });
      // Typed "XXL", stored the way Cambodian shops write it.
      expect(product.variants.map((v: { size: string }) => v.size)).toEqual(['M', 'L', '2XL']);
      expect(product.variants[0]).toMatchObject({
        color: 'Black',
        price: '10.00',
        priceOverride: null,
        stockQuantity: 20,
      });
      expect(product.variants[2]).toMatchObject({
        price: '12.50',
        priceOverride: '12.50',
        stockQuantity: 0,
        isLowStock: true,
      });
      expect(product.variants[0].sku).toMatch(/^E\w*-BLA-M$/);

      const movements = await prisma.stockMovement.findMany({
        where: { variant: { productId: product.id } },
      });
      expect(movements).toHaveLength(2);
      expect(movements.every((m) => m.type === 'IN' && m.quantity === 20)).toBe(true);
    });

    it('TC09: rejects a price of -5, 0, or 3 decimals', async () => {
      for (const basePrice of [-5, 0, '10.999', 'abc']) {
        const res = await createProduct({ name: `Bad ${RUN}`, basePrice }).expect(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('rejects the same size + color twice', async () => {
      await createProduct({
        name: `Dup ${RUN}`,
        basePrice: 10,
        variants: [
          { size: 'M', color: 'Red' },
          { size: 'm', color: 'red' },
        ],
      }).expect(400);
    });

    it('TC04: updating the price $10 → $12 shows at once in the (cached) store', async () => {
      const created = await createProduct({
        name: `E2E ${RUN} Price Tee`,
        basePrice: '10.00',
        variants: [{ size: 'M', color: 'White', initialStock: 5 }],
      }).expect(201);
      const slug = created.body.data.slug;

      const before = await api().get(`/api/v1/store/products/${slug}`).expect(200);
      expect(before.body.data.variants[0].price).toBe('10.00');

      await api()
        .patch(`/api/v1/admin/products/${created.body.data.id}`)
        .set(as(staff))
        .send({ basePrice: 12 })
        .expect(200);

      const after = await api().get(`/api/v1/store/products/${slug}`).expect(200);
      expect(after.body.data.variants[0].price).toBe('12.00');

      const audit = await prisma.auditLog.findFirst({
        where: { entityId: created.body.data.id, action: 'product.price_change' },
      });
      expect(audit?.before).toMatchObject({ basePrice: '10.00' });
    });

    it('gives a second product with the same name its own slug', async () => {
      const a = await createProduct({ name: `E2E ${RUN} Twin`, basePrice: 1 }).expect(201);
      const b = await createProduct({ name: `E2E ${RUN} Twin`, basePrice: 1 }).expect(201);
      expect(b.body.data.slug).toBe(`${a.body.data.slug}-2`);
    });

    it('soft delete hides the product, keeps the row, frees the slug; admin only', async () => {
      const created = await createProduct({ name: `E2E ${RUN} Gone`, basePrice: 3 }).expect(201);
      const { id, slug } = created.body.data;

      await api().delete(`/api/v1/admin/products/${id}`).set(as(staff)).expect(403);
      await api().delete(`/api/v1/admin/products/${id}`).set(as(admin)).expect(204);

      await api().get(`/api/v1/store/products/${slug}`).expect(404);
      await api().get(`/api/v1/admin/products/${id}`).set(as(admin)).expect(404);
      expect(await prisma.product.findUnique({ where: { id } })).not.toBeNull();

      await createProduct({ name: `E2E ${RUN} Gone`, slug, basePrice: 3 }).expect(201);
    });
  });

  describe('store search & filters (TC07)', () => {
    beforeAll(async () => {
      await createProduct({
        name: `E2E ${RUN} Search Shirt`,
        description: 'Linen summer shirt',
        basePrice: 20,
        variants: [
          { size: 'S', color: 'Blue', initialStock: 3 },
          { size: 'XL', color: 'Blue', price: 25 },
        ],
      }).expect(201);
      await createProduct({
        name: `E2E ${RUN} Hidden Shirt`,
        basePrice: 20,
        isActive: false,
        variants: [{ size: 'S', color: 'Blue', initialStock: 3 }],
      }).expect(201);
    });

    const search = (params: Record<string, string>) =>
      api()
        .get(`/api/v1/store/products?${new URLSearchParams({ category: childSlug, ...params })}`)
        .expect(200);
    const names = (res: request.Response) => res.body.data.map((p: { name: string }) => p.name);

    it('finds by name, description and SKU; hides inactive products', async () => {
      expect(names(await search({ search: 'search shirt' }))).toEqual([`E2E ${RUN} Search Shirt`]);
      expect(names(await search({ search: 'LINEN' }))).toEqual([`E2E ${RUN} Search Shirt`]);
      expect(names(await search({ search: 'Hidden' }))).toEqual([]);
    });

    it('a parent category includes its sub-categories', async () => {
      const parentSlug = (await prisma.category.findUniqueOrThrow({ where: { id: parentId } }))
        .slug;
      const res = await api()
        .get(`/api/v1/store/products?category=${parentSlug}&search=Search%20Shirt`)
        .expect(200);
      expect(res.body.meta.total).toBe(1);
    });

    it('filters by size, color, stock and price (variant price overrides count)', async () => {
      expect(names(await search({ search: RUN, size: 'xl', color: 'blue' }))).toContain(
        `E2E ${RUN} Search Shirt`,
      );
      expect(names(await search({ search: RUN, size: 'XXXL' }))).toEqual([]);

      // Only the XL variant costs 25, and it has no stock.
      expect(
        names(await search({ search: 'Search Shirt', minPrice: '24', maxPrice: '26' })),
      ).toHaveLength(1);
      expect(names(await search({ search: 'Search Shirt', minPrice: '30' }))).toHaveLength(0);

      const card = (await search({ search: 'Search Shirt' })).body.data[0];
      expect(card).toMatchObject({
        priceFrom: '20.00',
        priceTo: '25.00',
        sizes: ['S', 'XL'],
        colors: ['Blue'],
        inStock: true,
      });
    });

    it('filter menus list the sizes (in size order), colours and price range that exist', async () => {
      const res = await api()
        .get(
          `/api/v1/store/products/filters?${new URLSearchParams({ category: childSlug, search: 'Search Shirt' })}`,
        )
        .expect(200);
      // The hidden product's sizes/colours are not offered.
      expect(res.body.data).toEqual({
        sizes: ['S', 'XL'],
        colors: ['Blue'],
        price: { min: '20.00', max: '25.00' },
      });
      const none = await api()
        .get('/api/v1/store/products/filters?category=no-such-category')
        .expect(200);
      expect(none.body.data).toEqual({ sizes: [], colors: [], price: { min: null, max: null } });
    });

    it('an unknown category returns nothing (not everything)', async () => {
      const res = await api().get('/api/v1/store/products?category=no-such-category').expect(200);
      expect(res.body.meta.total).toBe(0);
    });

    it('store detail shows "only N left" but never the exact large stock', async () => {
      const created = await createProduct({
        name: `E2E ${RUN} Big Stock`,
        basePrice: 9,
        variants: [{ size: 'M', color: 'Grey', initialStock: 500 }],
      }).expect(201);
      const res = await api().get(`/api/v1/store/products/${created.body.data.slug}`).expect(200);
      expect(res.body.data.variants[0]).toMatchObject({ inStock: true, available: 10 });
      // Look at every value, not the raw text: an id or timestamp may contain the digits "500".
      const values: unknown[] = [];
      const keys: string[] = [];
      const walk = (node: unknown): void => {
        if (Array.isArray(node)) node.forEach(walk);
        else if (node && typeof node === 'object') {
          for (const [key, value] of Object.entries(node)) {
            keys.push(key);
            walk(value);
          }
        } else values.push(node);
      };
      walk(res.body);
      expect(values).not.toContain(500);
      expect(values).not.toContain('500');
      expect(keys).not.toContain('stockQuantity');
    });
  });

  describe('variants', () => {
    it('adds a variant, changes its price override, and resets it', async () => {
      const created = await createProduct({ name: `E2E ${RUN} Variant Tee`, basePrice: 8 }).expect(
        201,
      );
      const productId = created.body.data.id;

      const added = await api()
        .post(`/api/v1/admin/products/${productId}/variants`)
        .set(as(staff))
        .send({ size: 'L', color: 'Green', initialStock: 4, lowStockThreshold: 5 })
        .expect(201);
      expect(added.body.data).toMatchObject({ price: '8.00', stockQuantity: 4, isLowStock: true });

      const id = added.body.data.id;
      const priced = await api()
        .patch(`/api/v1/admin/variants/${id}`)
        .set(as(staff))
        .send({ price: '9.90' })
        .expect(200);
      expect(priced.body.data).toMatchObject({ price: '9.90', priceOverride: '9.90' });
      const reset = await api()
        .patch(`/api/v1/admin/variants/${id}`)
        .set(as(staff))
        .send({ price: null })
        .expect(200);
      expect(reset.body.data).toMatchObject({ price: '8.00', priceOverride: null });

      // Stock is never edited here: unknown field → 400.
      await api()
        .patch(`/api/v1/admin/variants/${id}`)
        .set(as(admin))
        .send({ stockQuantity: 999 })
        .expect(400);

      const dup = await api()
        .post(`/api/v1/admin/products/${productId}/variants`)
        .set(as(staff))
        .send({ size: 'l', color: 'green' })
        .expect(409);
      expect(dup.body.error.code).toBe('DUPLICATE');
    });

    it('low-stock filter finds products with a variant at or below its threshold', async () => {
      const created = await createProduct({
        name: `E2E ${RUN} Low Stock`,
        basePrice: 8,
        variants: [{ size: 'M', color: 'Pink', initialStock: 2, lowStockThreshold: 3 }],
      }).expect(201);
      const res = await api()
        .get(`/api/v1/admin/products?lowStock=true&search=${encodeURIComponent(`E2E ${RUN} Low`)}`)
        .set(as(staff))
        .expect(200);
      expect(res.body.data.map((p: { id: string }) => p.id)).toEqual([created.body.data.id]);
      expect(res.body.data[0]).toMatchObject({ totalStock: 2, lowStockCount: 1, variantCount: 1 });
    });

    it('a sold variant cannot be deleted; an unsold one can', async () => {
      const created = await createProduct({
        name: `E2E ${RUN} Sold Tee`,
        basePrice: 10,
        variants: [
          { size: 'M', color: 'Red', initialStock: 5 },
          { size: 'L', color: 'Red' },
        ],
      }).expect(201);
      const [sold, unsold] = created.body.data.variants;

      const order = await prisma.order.create({
        data: { orderNo: `E2E-${RUN}-1`, channel: 'POS', subtotal: 10, total: 10 },
      });
      await prisma.orderItem.create({
        data: {
          orderId: order.id,
          variantId: sold.id,
          productName: 'x',
          sku: sold.sku,
          size: 'M',
          color: 'Red',
          quantity: 1,
          unitPrice: 10,
          lineTotal: 10,
        },
      });

      const res = await api()
        .delete(`/api/v1/admin/variants/${sold.id}`)
        .set(as(admin))
        .expect(409);
      expect(res.body.error.code).toBe('VARIANT_HAS_SALES');
      await api().delete(`/api/v1/admin/variants/${unsold.id}`).set(as(admin)).expect(204);
    });
  });
});
