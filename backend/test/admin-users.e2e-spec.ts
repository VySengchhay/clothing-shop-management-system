import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AuthProvider, Role, UserStatus } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { createTestApp } from './helpers/app.js';

const RUN = crypto.randomUUID().slice(0, 8);
const email = (name: string) => `e2e-${RUN}-${name}@example.com`;

describe('Admin: users & staff invites (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let auth: AuthService;

  /** Creates a user with a role and returns { id, token, refresh }. */
  async function userWithRole(name: string, role: Role) {
    const { refresh } = await auth.signInWithIdentity(
      {
        provider: AuthProvider.GOOGLE,
        providerUserId: `g-${RUN}-${name}`,
        email: email(name),
        emailVerified: true,
        name: `E2E ${RUN} ${name}`,
      },
      {},
    );
    const user = await prisma.user.update({ where: { email: email(name) }, data: { role } });
    const { session, refresh: rotated } = await auth.refresh(refresh.token, {});
    return { id: user.id, token: session.accessToken, refresh: rotated.token };
  }

  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    auth = app.get(AuthService);
  });

  afterAll(async () => {
    const ours = { name: { startsWith: `E2E ${RUN}` } };
    await prisma.staffInvite.deleteMany({ where: { invitedBy: ours } });
    await prisma.auditLog.deleteMany({ where: { user: ours } });
    await prisma.user.deleteMany({ where: ours });
    await app.close();
  });

  it('only admins can manage users', async () => {
    const staff = await userWithRole('plainstaff', Role.STAFF);
    const customer = await userWithRole('plaincustomer', Role.CUSTOMER);
    await api()
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${staff.token}`)
      .expect(403);
    await api()
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${customer.token}`)
      .expect(403);
    await api().get('/api/v1/admin/users').expect(401);
  });

  it('lists and searches users with pagination meta', async () => {
    const admin = await userWithRole('lister', Role.ADMIN);
    await userWithRole('findme', Role.CUSTOMER);

    const res = await api()
      .get(`/api/v1/admin/users?search=${RUN}-findme&limit=5`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(res.body.meta).toMatchObject({ page: 1, limit: 5, total: 1, totalPages: 1 });
    expect(res.body.data[0]).toMatchObject({
      email: email('findme'),
      role: 'CUSTOMER',
      status: 'ACTIVE',
      loginMethods: ['GOOGLE'],
    });

    const bad = await api()
      .get('/api/v1/admin/users?limit=500&role=BOSS')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('invites by email: applied at once to an existing account, audited', async () => {
    const admin = await userWithRole('inviter1', Role.ADMIN);
    const shopper = await userWithRole('shopper', Role.CUSTOMER);

    const res = await api()
      .post('/api/v1/admin/staff-invites')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ email: email('shopper').toUpperCase() })
      .expect(201);
    expect(res.body.data).toMatchObject({
      email: email('shopper'),
      role: 'STAFF',
      status: 'ACCEPTED',
    });

    const user = await prisma.user.findUniqueOrThrow({ where: { id: shopper.id } });
    expect(user.role).toBe(Role.STAFF);
    const audit = await prisma.auditLog.findFirst({
      where: { userId: admin.id, action: 'staff_invite.create_and_apply' },
    });
    expect(audit).not.toBeNull();

    const again = await api()
      .post('/api/v1/admin/staff-invites')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ email: email('shopper') })
      .expect(409);
    expect(again.body.error.code).toBe('ALREADY_HAS_ROLE');
  });

  it('invites a Telegram username that has no account yet, then cancels it', async () => {
    const admin = await userWithRole('inviter2', Role.ADMIN);
    const res = await api()
      .post('/api/v1/admin/staff-invites')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ telegramUsername: `@E2E_${RUN}_new`, role: 'STAFF' })
      .expect(201);
    expect(res.body.data).toMatchObject({ telegramUsername: `e2e_${RUN}_new`, status: 'PENDING' });

    await api()
      .delete(`/api/v1/admin/staff-invites/${res.body.data.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(204);
    // The activity log keeps who the invite was for.
    const log = await prisma.auditLog.findFirst({
      where: { action: 'staff_invite.revoke', entityId: res.body.data.id },
    });
    expect(log?.before).toMatchObject({ telegramUsername: `e2e_${RUN}_new`, role: 'STAFF' });
    await api()
      .delete(`/api/v1/admin/staff-invites/${res.body.data.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(404);
  });

  it('an invite needs exactly one of email / Telegram username', async () => {
    const admin = await userWithRole('inviter3', Role.ADMIN);
    for (const body of [
      {},
      { email: email('x'), telegramUsername: 'someone_ok' },
      { email: 'not-an-email' },
    ]) {
      await api()
        .post('/api/v1/admin/staff-invites')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(body)
        .expect(400);
    }
  });

  it('cannot remove your own admin access', async () => {
    const admin = await userWithRole('selfie', Role.ADMIN);
    const res = await api()
      .patch(`/api/v1/admin/users/${admin.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'STAFF' })
      .expect(409);
    expect(res.body.error.code).toBe('CANNOT_DEMOTE_SELF');
  });

  it('keeps at least one active admin', async () => {
    const first = await userWithRole('admin-a', Role.ADMIN);
    const second = await userWithRole('admin-b', Role.ADMIN);
    // Pretend these two are the only admins.
    const others = await prisma.user.findMany({
      where: { role: Role.ADMIN, id: { notIn: [first.id, second.id] } },
      select: { id: true },
    });
    await prisma.user.updateMany({
      where: { id: { in: others.map((o) => o.id) } },
      data: { role: Role.STAFF },
    });
    try {
      await api()
        .patch(`/api/v1/admin/users/${second.id}`)
        .set('Authorization', `Bearer ${first.token}`)
        .send({ role: 'STAFF' })
        .expect(200);
      // `first` is now the last admin; `second` (staff) can't act, and nobody can remove `first`.
      const res = await api()
        .patch(`/api/v1/admin/users/${first.id}`)
        .set('Authorization', `Bearer ${first.token}`)
        .send({ status: 'DISABLED' })
        .expect(409);
      expect(res.body.error.code).toBe('CANNOT_DEMOTE_SELF');
    } finally {
      await prisma.user.updateMany({
        where: { id: { in: others.map((o) => o.id) } },
        data: { role: Role.ADMIN },
      });
    }
  });

  it('disabling a user signs them out everywhere immediately', async () => {
    const admin = await userWithRole('disabler', Role.ADMIN);
    const victim = await userWithRole('tobedisabled', Role.STAFF);

    const res = await api()
      .patch(`/api/v1/admin/users/${victim.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'DISABLED' })
      .expect(200);
    expect(res.body.data.status).toBe(UserStatus.DISABLED);

    await api().get('/api/v1/auth/me').set('Authorization', `Bearer ${victim.token}`).expect(401);
    await api()
      .post('/api/v1/auth/refresh')
      .set('Cookie', `csm_rt=${encodeURIComponent(victim.refresh)}`)
      .expect(401);
  });

  it('rejects unknown fields and a bad id', async () => {
    const admin = await userWithRole('strict', Role.ADMIN);
    await api()
      .patch(`/api/v1/admin/users/${admin.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ email: 'hacker@example.com' })
      .expect(400);
    await api()
      .get('/api/v1/admin/users/not-a-uuid')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(400);
  });
});
