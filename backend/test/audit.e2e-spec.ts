import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AuthProvider, Role } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { cookieValue, createTestApp } from './helpers/app.js';

const RUN = crypto.randomUUID().slice(0, 8);

describe('Audit log (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: string;
  let adminId: string;
  let staff: string;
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

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    ({ token: admin, id: adminId } = await signIn('admin', Role.ADMIN));
    ({ token: staff } = await signIn('staff', Role.STAFF));
  });

  afterAll(async () => {
    const ours = { name: { startsWith: `E2E ${RUN}` } };
    await prisma.category.deleteMany({ where: { slug: { startsWith: `e2e-${RUN}` } } });
    await prisma.auditLog.deleteMany({ where: { user: ours } });
    await prisma.user.deleteMany({ where: ours });
    await app.close();
  });

  it('records the request id and client IP with each change, and admins can search it', async () => {
    const res = await api()
      .post('/api/v1/admin/categories')
      .set(as(admin))
      .send({ name: `E2E ${RUN} Hats` })
      .expect(201);
    const requestId = res.headers['x-request-id'];
    const categoryId = res.body.data.id;

    const found = await api()
      .get(`/api/v1/admin/audit-logs?entity=category&entityId=${categoryId}`)
      .set(as(admin))
      .expect(200);
    expect(found.body.meta.total).toBe(1);
    expect(found.body.data[0]).toMatchObject({
      action: 'category.create',
      entity: 'category',
      entityId: categoryId,
      requestId,
      user: { name: `E2E ${RUN} admin`, role: 'ADMIN' },
    });
    expect(found.body.data[0].ip).toMatch(/127\.0\.0\.1|::1/);

    const prefix = await api()
      .get(`/api/v1/admin/audit-logs?action=category.*&entityId=${categoryId}`)
      .set(as(admin))
      .expect(200);
    expect(prefix.body.meta.total).toBe(1);
  });

  it('sign-ins are recorded', async () => {
    const res = await api()
      .get(`/api/v1/admin/audit-logs?action=auth.login&userId=${adminId}`)
      .set(as(admin))
      .expect(200);
    expect(res.body.data[0]).toMatchObject({
      action: 'auth.login',
      after: { provider: 'GOOGLE', newUser: true },
    });
  });

  it('a stolen (reused) refresh token is recorded', async () => {
    const auth = app.get(AuthService);
    const { refresh } = await auth.signInWithIdentity(
      {
        provider: AuthProvider.GOOGLE,
        providerUserId: `g-${RUN}-admin`,
        email: `e2e-${RUN}-admin@example.com`,
        emailVerified: true,
        name: `E2E ${RUN} admin`,
      },
      {},
    );
    const first = await api()
      .post('/api/v1/auth/refresh')
      .set('Cookie', `csm_rt=${refresh.token}`)
      .expect(200);
    expect(cookieValue(first.headers['set-cookie'], 'csm_rt')).not.toBe(refresh.token);
    // Older than the 20 s grace period → treated as stolen.
    await prisma.refreshToken.updateMany({
      where: { userId: adminId, revokedAt: { not: null } },
      data: { revokedAt: new Date(Date.now() - 60_000) },
    });
    await api().post('/api/v1/auth/refresh').set('Cookie', `csm_rt=${refresh.token}`).expect(401);

    const res = await api()
      .get(`/api/v1/admin/audit-logs?action=auth.token_reuse&userId=${adminId}`)
      .set(as(admin))
      .expect(200);
    expect(res.body.meta.total).toBe(1);
  });

  it('only admins may read the audit log', async () => {
    await api().get('/api/v1/admin/audit-logs').set(as(staff)).expect(403);
    await api().get('/api/v1/admin/audit-logs').expect(401);
    await api().get('/api/v1/admin/audit-logs?userId=nope').set(as(admin)).expect(400);
  });
});
