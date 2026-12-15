import type { NestExpressApplication } from '@nestjs/platform-express';
import sharp from 'sharp';
import request from 'supertest';
import { AuthProvider, Role } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { StorageService } from '../src/infra/storage/storage.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { createTestApp } from './helpers/app.js';
import { FakeStorage } from './helpers/fake-storage.js';

const RUN = crypto.randomUUID().slice(0, 8);

function photo(width = 1600, height = 2000, format: 'jpeg' | 'png' = 'jpeg') {
  return sharp({ create: { width, height, channels: 3, background: { r: 200, g: 80, b: 40 } } })
    [format]()
    .toBuffer();
}

describe('Product images (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const storage = new FakeStorage();
  let staff: string;
  let customer: string;
  let categoryId: string;

  const api = () => request(app.getHttpServer());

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

  async function newProduct(name: string) {
    const res = await api()
      .post('/api/v1/admin/products')
      .set('Authorization', `Bearer ${staff}`)
      .send({
        name: `E2E ${RUN} ${name}`,
        categoryId,
        basePrice: 10,
        variants: [{ size: 'M', color: 'Red' }],
      })
      .expect(201);
    return res.body.data as { id: string; slug: string };
  }

  function upload(productId: string, files: { buffer: Buffer; name: string }[], token = staff) {
    let req = api()
      .post(`/api/v1/admin/products/${productId}/images`)
      .set('Authorization', `Bearer ${token}`);
    for (const file of files) req = req.attach('files', file.buffer, file.name);
    return req;
  }

  beforeAll(async () => {
    app = await createTestApp((builder) =>
      builder.overrideProvider(StorageService).useValue(storage),
    );
    prisma = app.get(PrismaService);
    staff = await tokenFor('staff', Role.STAFF);
    customer = await tokenFor('customer', Role.CUSTOMER);
    const category = await prisma.category.create({
      data: { name: `E2E ${RUN}`, slug: `e2e-${RUN}-img` },
    });
    categoryId = category.id;
  });

  afterAll(async () => {
    await prisma.product.deleteMany({ where: { categoryId } });
    await prisma.category.delete({ where: { id: categoryId } });
    await prisma.auditLog.deleteMany({ where: { user: { name: { startsWith: `E2E ${RUN}` } } } });
    await prisma.user.deleteMany({ where: { name: { startsWith: `E2E ${RUN}` } } });
    await app.close();
  });

  it('uploads photos, stores two WebP sizes, and shows them in the store', async () => {
    const product = await newProduct('Photo Tee');
    const res = await upload(product.id, [
      { buffer: await photo(), name: 'front.jpg' },
      { buffer: await photo(900, 900, 'png'), name: 'back.png' },
    ]).expect(201);

    const images = res.body.data;
    expect(images).toHaveLength(2);
    expect(images[0]).toMatchObject({ isPrimary: true, sortOrder: 0, alt: `E2E ${RUN} Photo Tee` });
    expect(images[1]).toMatchObject({ isPrimary: false, sortOrder: 1 });
    expect(images[0].thumbUrl).toMatch(
      new RegExp(
        `^http://localhost:4000/api/v1/media/products/${product.id}/[0-9a-f-]{36}-thumb\\.webp$`,
      ),
    );

    // Stored as WebP, resized to fit 400×500 and 1200×1500, never enlarged.
    const key = (url: string) => url.split('/api/v1/media/')[1]!;
    const thumb = storage.objects.get(key(images[0].thumbUrl))!;
    const large = storage.objects.get(key(images[0].url))!;
    expect(thumb.contentType).toBe('image/webp');
    expect(await sharp(thumb.body).metadata()).toMatchObject({
      format: 'webp',
      width: 400,
      height: 500,
    });
    expect(await sharp(large.body).metadata()).toMatchObject({
      format: 'webp',
      width: 1200,
      height: 1500,
    });
    const smallLarge = storage.objects.get(key(images[1].url))!;
    expect(await sharp(smallLarge.body).metadata()).toMatchObject({ width: 900, height: 900 });

    const card = await api()
      .get(`/api/v1/store/products?search=${encodeURIComponent(`${RUN} Photo`)}`)
      .expect(200);
    expect(card.body.data[0].image).toEqual({ url: images[0].thumbUrl, alt: images[0].alt });
    const detail = await api().get(`/api/v1/store/products/${product.slug}`).expect(200);
    expect(detail.body.data.images.map((i: { id: string }) => i.id)).toEqual(
      images.map((i: { id: string }) => i.id),
    );
  });

  it('refuses files that are not images, tiny images, and oversized files', async () => {
    const product = await newProduct('Bad Files');
    const notImage = await upload(product.id, [
      { buffer: Buffer.from('hello, not a photo'), name: 'photo.jpg' },
    ]).expect(400);
    expect(notImage.body.error).toMatchObject({
      code: 'INVALID_IMAGE',
      details: { fileName: 'photo.jpg' },
    });

    const tiny = await upload(product.id, [
      { buffer: await photo(100, 100), name: 'tiny.jpg' },
    ]).expect(400);
    expect(tiny.body.error.code).toBe('INVALID_IMAGE');

    const big = Buffer.alloc(5 * 1024 * 1024 + 10, 1);
    await upload(product.id, [{ buffer: big, name: 'huge.jpg' }]).expect(413);

    await api()
      .post(`/api/v1/admin/products/${product.id}/images`)
      .set('Authorization', `Bearer ${staff}`)
      .expect(400);
    expect(await prisma.productImage.count({ where: { productId: product.id } })).toBe(0);
  });

  it('allows at most 8 photos per product', async () => {
    const product = await newProduct('Many Photos');
    const files = await Promise.all(
      Array.from({ length: 6 }, async (_, i) => ({
        buffer: await photo(300, 300),
        name: `${i}.jpg`,
      })),
    );
    await upload(product.id, files).expect(201);
    const res = await upload(product.id, files.slice(0, 3)).expect(409);
    expect(res.body.error).toMatchObject({
      code: 'TOO_MANY_IMAGES',
      details: { existing: 6, adding: 3, max: 8 },
    });
  });

  it('removes uploaded files again when saving fails half-way', async () => {
    const product = await newProduct('Rollback');
    const before = storage.objects.size;
    storage.failNextPut = true;
    await upload(product.id, [{ buffer: await photo(400, 400), name: 'a.jpg' }]).expect(500);
    expect(storage.objects.size).toBe(before);
    expect(await prisma.productImage.count({ where: { productId: product.id } })).toBe(0);
  });

  it('changes the main photo, reorders, deletes (next becomes main) — staff only', async () => {
    const product = await newProduct('Order');
    const files = await Promise.all(
      [1, 2, 3].map(async (i) => ({ buffer: await photo(300, 300), name: `${i}.jpg` })),
    );
    const [a, b, c] = (await upload(product.id, files).expect(201)).body.data;
    const base = `/api/v1/admin/products/${product.id}/images`;
    const auth = { Authorization: `Bearer ${staff}` };

    await api()
      .patch(`${base}/${a.id}`)
      .set('Authorization', `Bearer ${customer}`)
      .send({ alt: 'x' })
      .expect(403);

    const primary = await api()
      .patch(`${base}/${c.id}`)
      .set(auth)
      .send({ isPrimary: true, alt: 'Back view' })
      .expect(200);
    expect(primary.body.data[0]).toMatchObject({ id: c.id, isPrimary: true, alt: 'Back view' });

    const reordered = await api()
      .put(`${base}/order`)
      .set(auth)
      .send({ imageIds: [c.id, b.id, a.id] })
      .expect(200);
    expect(reordered.body.data.map((i: { id: string }) => i.id)).toEqual([c.id, b.id, a.id]);
    await api()
      .put(`${base}/order`)
      .set(auth)
      .send({ imageIds: [c.id, b.id] })
      .expect(400);

    const cKey = c.thumbUrl.split('/api/v1/media/')[1];
    const afterDelete = await api().delete(`${base}/${c.id}`).set(auth).expect(200);
    expect(afterDelete.body.data.map((i: { id: string }) => i.id)).toEqual([b.id, a.id]);
    expect(afterDelete.body.data[0].isPrimary).toBe(true);
    expect(storage.objects.has(cKey)).toBe(false);
  });

  it('/media redirects to a signed link for product images only', async () => {
    const product = await newProduct('Media');
    const [image] = (
      await upload(product.id, [{ buffer: await photo(300, 300), name: 'm.jpg' }]).expect(201)
    ).body.data;
    const path = image.thumbUrl.replace('http://localhost:4000', '');

    const res = await api().get(path).expect(302);
    expect(res.headers.location).toMatch(
      /^http:\/\/localhost:9000\/test-bucket\/products\/.+X-Amz-Signature=fake$/,
    );
    expect(res.headers['cache-control']).toBe('public, max-age=3600');
    // The store is another origin: without this, browsers refuse to show the image.
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');

    for (const bad of [
      '/api/v1/media/secrets/backup.sql',
      `/api/v1/media/products/${product.id}/../../secrets.txt`,
      `/api/v1/media/products/${product.id}/not-a-uuid-thumb.webp`,
    ]) {
      await api().get(bad).expect(404);
    }
  });
});
