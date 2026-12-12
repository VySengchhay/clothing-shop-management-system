import { Controller, Get } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { Roles } from '../src/common/auth/auth.decorators.js';
import { AuthProvider, Role, UserStatus } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { AuthService, type ExternalIdentity } from '../src/modules/auth/auth.service.js';
import { REFRESH_COOKIE } from '../src/modules/auth/auth-cookies.js';
import { cookieValue, createTestApp } from './helpers/app.js';

@Controller('e2e-test')
class RoleProbeController {
  @Get('anyone')
  anyone() {
    return 'ok';
  }

  @Get('staff')
  @Roles(Role.ADMIN, Role.STAFF)
  staff() {
    return 'ok';
  }

  @Get('admin')
  @Roles(Role.ADMIN)
  admin() {
    return 'ok';
  }
}

const RUN = crypto.randomUUID().slice(0, 8);
const email = (name: string) => `e2e-${RUN}-${name}@example.com`;

describe('Auth (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let auth: AuthService;

  const identity = (name: string, extra: Partial<ExternalIdentity> = {}): ExternalIdentity => ({
    provider: AuthProvider.GOOGLE,
    providerUserId: `google-${RUN}-${name}`,
    email: email(name),
    emailVerified: true,
    name: `E2E ${name}`,
    ...extra,
  });

  /** Signs in like the Google callback does and returns the refresh cookie value. */
  async function signIn(name: string, extra: Partial<ExternalIdentity> = {}) {
    const { refresh } = await auth.signInWithIdentity(identity(name, extra), {});
    return refresh.token;
  }

  function refreshWith(token: string) {
    return request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE}=${encodeURIComponent(token)}`);
  }

  async function accessTokenFor(name: string, extra: Partial<ExternalIdentity> = {}) {
    const res = await refreshWith(await signIn(name, extra)).expect(200);
    return res.body.data.accessToken as string;
  }

  beforeAll(async () => {
    app = await createTestApp(undefined, { controllers: [RoleProbeController] });
    prisma = app.get(PrismaService);
    auth = app.get(AuthService);
  });

  afterAll(async () => {
    await prisma.staffInvite.deleteMany({ where: { email: { startsWith: `e2e-${RUN}-` } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: `e2e-${RUN}-` } } });
    await prisma.user.deleteMany({ where: { name: { startsWith: `E2E ${RUN}` } } });
    await app.close();
  });

  describe('refresh tokens', () => {
    it('exchanges the cookie for an access token and rotates the cookie', async () => {
      const first = await signIn('rotate');
      const res = await refreshWith(first).expect(200);

      expect(res.body.data).toMatchObject({
        accessToken: expect.any(String),
        expiresIn: 900,
        user: { email: email('rotate'), role: 'CUSTOMER' },
      });
      expect(res.headers['cache-control']).toBe('no-store');
      const next = cookieValue(res.headers['set-cookie'], REFRESH_COOKIE);
      expect(next).toBeTruthy();
      expect(next).not.toBe(first);
      expect(res.headers['set-cookie']!.toString()).toMatch(/HttpOnly/i);
      expect(res.headers['set-cookie']!.toString()).toMatch(/Path=\/api\/v1\/auth/);

      await refreshWith(next!).expect(200);
    });

    it('answers 401 without a cookie or with an unknown token', async () => {
      const none = await request(app.getHttpServer()).post('/api/v1/auth/refresh').expect(401);
      expect(none.body.error.code).toBe('INVALID_REFRESH_TOKEN');
      await refreshWith('not-a-real-token').expect(401);
    });

    it('a rotated token reused right away (two tabs) fails without signing the user out', async () => {
      const first = await signIn('race');
      const res = await refreshWith(first).expect(200);
      const second = cookieValue(res.headers['set-cookie'], REFRESH_COOKIE)!;

      await refreshWith(first).expect(401);
      await refreshWith(second).expect(200); // family still alive
    });

    it('a rotated token reused later (stolen copy) revokes the whole family', async () => {
      const first = await signIn('theft');
      const res = await refreshWith(first).expect(200);
      const second = cookieValue(res.headers['set-cookie'], REFRESH_COOKIE)!;

      // Pretend the first token was rotated a minute ago.
      const user = await prisma.user.findUniqueOrThrow({ where: { email: email('theft') } });
      await prisma.refreshToken.updateMany({
        where: { userId: user.id, replacedById: { not: null } },
        data: { revokedAt: new Date(Date.now() - 60_000) },
      });

      await refreshWith(first).expect(401);
      await refreshWith(second).expect(401); // the legitimate copy is gone too
    });

    it('rejects an expired refresh token', async () => {
      const token = await signIn('expired');
      const user = await prisma.user.findUniqueOrThrow({ where: { email: email('expired') } });
      await prisma.refreshToken.updateMany({
        where: { userId: user.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      await refreshWith(token).expect(401);
    });

    it('logout revokes the token and clears the cookie', async () => {
      const token = await signIn('logout');
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set('Cookie', `${REFRESH_COOKIE}=${encodeURIComponent(token)}`)
        .expect(204);
      expect(res.headers['set-cookie']!.toString()).toMatch(/csm_rt=;/);
      await refreshWith(token).expect(401);
    });

    it('logout-all signs out every device', async () => {
      const phone = await signIn('everywhere');
      const laptop = await signIn('everywhere');
      const access = (await refreshWith(phone).expect(200)).body.data.accessToken;

      await request(app.getHttpServer())
        .post('/api/v1/auth/logout-all')
        .set('Authorization', `Bearer ${access}`)
        .expect(204);
      await refreshWith(laptop).expect(401);
    });
  });

  describe('access tokens and roles', () => {
    it('GET /auth/me needs a token (TC01/TC02 at the API level)', async () => {
      const none = await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);
      expect(none.body.error.code).toBe('UNAUTHORIZED');

      const bad = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer nope')
        .expect(401);
      expect(bad.body.error.code).toBe('TOKEN_EXPIRED');

      const token = await accessTokenFor('me');
      const me = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(me.body.data).toMatchObject({ email: email('me'), role: 'CUSTOMER' });
      expect(me.body.data.status).toBeUndefined();
    });

    it('enforces @Roles: customer < staff < admin', async () => {
      const customer = await accessTokenFor('customer');
      const staff = await accessTokenFor('staff');
      const admin = await accessTokenFor('admin');
      await prisma.user.update({ where: { email: email('staff') }, data: { role: Role.STAFF } });
      await prisma.user.update({ where: { email: email('admin') }, data: { role: Role.ADMIN } });

      const get = (path: string, token: string) =>
        request(app.getHttpServer())
          .get(`/api/v1/e2e-test/${path}`)
          .set('Authorization', `Bearer ${token}`);

      await get('anyone', customer).expect(200);
      expect((await get('staff', customer).expect(403)).body.error.code).toBe('FORBIDDEN');
      await get('staff', staff).expect(200);
      await get('admin', staff).expect(403);
      await get('admin', admin).expect(200);
    });

    it('a role change applies to the next request, without a new token', async () => {
      const token = await accessTokenFor('promoted');
      const get = () =>
        request(app.getHttpServer())
          .get('/api/v1/e2e-test/admin')
          .set('Authorization', `Bearer ${token}`);
      await get().expect(403);
      await prisma.user.update({ where: { email: email('promoted') }, data: { role: Role.ADMIN } });
      await get().expect(200);
    });

    it('a disabled account is locked out immediately', async () => {
      const token = await signIn('disabled');
      const access = (await refreshWith(token).expect(200)).body.data.accessToken;
      await prisma.user.update({
        where: { email: email('disabled') },
        data: { status: UserStatus.DISABLED },
      });

      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${access}`)
        .expect(401);
      await expect(auth.signInWithIdentity(identity('disabled'), {})).rejects.toMatchObject({
        code: 'ACCOUNT_DISABLED',
      });
    });
  });

  describe('signing in with an external identity', () => {
    it('links a Google login to an existing user with the same verified email (seeded admin)', async () => {
      const admin = await prisma.user.create({
        data: { email: email('seeded'), name: 'Seeded Admin', role: Role.ADMIN },
      });
      await signIn('seeded', { avatarUrl: 'https://example.com/a.png' });

      const accounts = await prisma.authAccount.findMany({ where: { userId: admin.id } });
      expect(accounts).toHaveLength(1);
      const after = await prisma.user.findUniqueOrThrow({ where: { id: admin.id } });
      expect(after.role).toBe(Role.ADMIN);
      expect(after.avatarUrl).toBe('https://example.com/a.png');
      expect(after.lastLoginAt).not.toBeNull();
    });

    it('does not link by an unverified email', async () => {
      const existing = await prisma.user.create({
        data: { email: email('victim'), name: 'Victim', role: Role.ADMIN },
      });
      await signIn('victim', {
        emailVerified: false,
        providerUserId: `attacker-${RUN}`,
        name: `E2E ${RUN} attacker`,
      });

      const linked = await prisma.authAccount.findMany({ where: { userId: existing.id } });
      expect(linked).toHaveLength(0);
    });

    it('the same Google account always maps to the same user', async () => {
      await signIn('repeat');
      await signIn('repeat');
      expect(await prisma.user.count({ where: { email: email('repeat') } })).toBe(1);
    });

    it('accepts a pending staff invite on first login', async () => {
      const inviter = await prisma.user.create({
        data: { email: email('inviter'), name: 'Inviter', role: Role.ADMIN },
      });
      await prisma.staffInvite.create({
        data: {
          email: email('newstaff'),
          role: Role.STAFF,
          invitedById: inviter.id,
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      });

      await signIn('newstaff');
      const user = await prisma.user.findUniqueOrThrow({ where: { email: email('newstaff') } });
      expect(user.role).toBe(Role.STAFF);
      const invite = await prisma.staffInvite.findFirstOrThrow({
        where: { email: email('newstaff') },
      });
      expect(invite.acceptedById).toBe(user.id);
    });
  });

  describe('Google redirect flow', () => {
    it('GET /auth/google redirects to Google with PKCE, state and nonce', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/auth/google?returnTo=/checkout')
        .expect(302);

      const url = new URL(res.headers.location!);
      expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
      expect(url.searchParams.get('code_challenge_method')).toBe('S256');
      expect(url.searchParams.get('code_challenge')).toBeTruthy();
      expect(url.searchParams.get('nonce')).toBeTruthy();
      expect(url.searchParams.get('scope')).toBe('openid email profile');
      expect(url.searchParams.get('redirect_uri')).toBe(process.env.GOOGLE_REDIRECT_URI);
      expect(cookieValue(res.headers['set-cookie'], 'csm_g_state')).toBe(
        url.searchParams.get('state'),
      );
    });

    it('a callback whose state does not match this browser is refused (login CSRF)', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/auth/google/callback?code=abc&state=forged')
        .set('Cookie', 'csm_g_state=other')
        .expect(302);
      expect(res.headers.location).toBe('http://localhost:3000/login?error=expired');
    });

    it('the user pressing Cancel on Google goes back to the login page', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/auth/google/callback?error=access_denied')
        .expect(302);
      expect(res.headers.location).toBe('http://localhost:3000/login?error=cancelled');
    });
  });
});
