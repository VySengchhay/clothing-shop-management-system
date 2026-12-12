import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AuthProvider, Role } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { REFRESH_COOKIE } from '../src/modules/auth/auth-cookies.js';
import { cookieValue, createTestApp } from './helpers/app.js';
import { now, signTelegram } from './helpers/telegram.js';

const RUN = crypto.randomUUID().slice(0, 8);
let seq = 0;
/** A fresh Telegram user id per test, so runs never collide. */
const tgId = () => 9_000_000_000 + (Number.parseInt(RUN, 16) % 1_000_000) * 100 + seq++;

describe('Telegram login (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma.staffInvite.deleteMany({
      where: { telegramUsername: { startsWith: `e2e_${RUN}` } },
    });
    await prisma.user.deleteMany({ where: { name: { startsWith: `E2E ${RUN}` } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: `e2e-${RUN}-` } } });
    await app.close();
  });

  const widget = (extra: Record<string, string | number> = {}) =>
    signTelegram({
      id: tgId(),
      first_name: `E2E ${RUN}`,
      last_name: 'Tester',
      username: `e2e_${RUN}_${seq}`,
      photo_url: 'https://t.me/i/userpic/320/test.jpg',
      auth_date: now(),
      ...extra,
    });

  it('GET /auth/telegram/config tells the frontend which bot to show', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/auth/telegram/config').expect(200);
    expect(res.body.data).toEqual({ enabled: true, botUsername: 'e2e_shop_bot' });
  });

  it('POST /auth/telegram signs in a new customer and returns a session + cookie', async () => {
    const data = widget();
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/telegram')
      .send(data)
      .expect(200);

    expect(res.body.data.accessToken).toEqual(expect.any(String));
    expect(res.body.data.user).toMatchObject({
      name: `E2E ${RUN} Tester`,
      role: 'CUSTOMER',
      email: null,
      avatarUrl: data.photo_url,
    });
    expect(cookieValue(res.headers['set-cookie'], REFRESH_COOKIE)).toBeTruthy();

    const account = await prisma.authAccount.findUniqueOrThrow({
      where: {
        provider_providerUserId: { provider: AuthProvider.TELEGRAM, providerUserId: data.id! },
      },
    });
    expect(account.username).toBe(data.username!.toLowerCase());
  });

  it('accepts numbers in the JSON body (as the widget callback sends them)', async () => {
    const data = widget();
    const body = { ...data, id: Number(data.id), auth_date: Number(data.auth_date) };
    await request(app.getHttpServer()).post('/api/v1/auth/telegram').send(body).expect(200);
  });

  it('refuses a forged or tampered signature', async () => {
    const data = widget();
    const tampered = { ...data, first_name: 'Someone Else' };
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/telegram')
      .send(tampered)
      .expect(401);
    expect(res.body.error.code).toBe('TELEGRAM_INVALID');

    const otherBot = signTelegram(
      { id: 1, first_name: 'x', auth_date: now() },
      '999:another-bot-token',
    );
    await request(app.getHttpServer()).post('/api/v1/auth/telegram').send(otherBot).expect(401);

    const extraField = { ...data, role: 'ADMIN' };
    await request(app.getHttpServer()).post('/api/v1/auth/telegram').send(extraField).expect(401);
  });

  it('refuses old login data', async () => {
    const old = widget({ auth_date: now() - 2 * 3600 });
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/telegram')
      .send(old)
      .expect(401);
    expect(res.body.error.code).toBe('TELEGRAM_EXPIRED');
  });

  it('refuses the same signed data twice (replay)', async () => {
    const data = widget();
    await request(app.getHttpServer()).post('/api/v1/auth/telegram').send(data).expect(200);
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/telegram')
      .send(data)
      .expect(401);
    expect(res.body.error.code).toBe('TELEGRAM_REPLAYED');
  });

  it('GET /auth/telegram/callback (redirect mode) sets the cookie and keeps returnTo', async () => {
    const data = widget();
    const query = new URLSearchParams({ returnTo: '/checkout', ...data });
    const res = await request(app.getHttpServer())
      .get(`/api/v1/auth/telegram/callback?${query}`)
      .expect(302);
    expect(res.headers.location).toBe('http://localhost:3000/auth/callback?returnTo=%2Fcheckout');
    expect(cookieValue(res.headers['set-cookie'], REFRESH_COOKIE)).toBeTruthy();

    const bad = await request(app.getHttpServer())
      .get(
        `/api/v1/auth/telegram/callback?${new URLSearchParams({ ...data, hash: '0'.repeat(64) })}`,
      )
      .expect(302);
    expect(bad.headers.location).toBe('http://localhost:3000/login?error=telegram_failed');
  });

  it('a pending invite for the Telegram username makes the user staff', async () => {
    const inviter = await prisma.user.create({
      data: {
        email: `e2e-${RUN}-inviter@example.com`,
        name: `E2E ${RUN} inviter`,
        role: Role.ADMIN,
      },
    });
    const username = `e2e_${RUN}_cashier`;
    await prisma.staffInvite.create({
      data: {
        telegramUsername: username,
        role: Role.STAFF,
        invitedById: inviter.id,
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });

    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/telegram')
      .send(widget({ username: `E2E_${RUN}_Cashier` })) // Telegram keeps the user's capitals
      .expect(200);
    expect(res.body.data.user.role).toBe('STAFF');
  });

  it('a signed-in Google user can link Telegram, then sign in with either', async () => {
    const auth = app.get(AuthService);
    const email = `e2e-${RUN}-linker@example.com`;
    const { refresh } = await auth.signInWithIdentity(
      {
        provider: AuthProvider.GOOGLE,
        providerUserId: `g-${RUN}-linker`,
        email,
        emailVerified: true,
        name: `E2E ${RUN} linker`,
      },
      {},
    );
    const { session } = await auth.refresh(refresh.token, {});

    const tg = widget();
    await request(app.getHttpServer())
      .post('/api/v1/auth/telegram/link')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send(tg)
      .expect(204);

    const viaTelegram = await request(app.getHttpServer())
      .post('/api/v1/auth/telegram')
      .send(widget({ id: tg.id!, username: tg.username!, auth_date: now() - (seq % 50) - 1 }))
      .expect(200);
    expect(viaTelegram.body.data.user.email).toBe(email);

    // Another user cannot take that Telegram account.
    const { refresh: other } = await auth.signInWithIdentity(
      {
        provider: AuthProvider.GOOGLE,
        providerUserId: `g-${RUN}-other`,
        email: `e2e-${RUN}-other@example.com`,
        emailVerified: true,
        name: `E2E ${RUN} other`,
      },
      {},
    );
    const { session: otherSession } = await auth.refresh(other.token, {});
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/telegram/link')
      .set('Authorization', `Bearer ${otherSession.accessToken}`)
      .send(widget({ id: tg.id!, username: tg.username!, auth_date: now() - (seq % 50) - 1 }))
      .expect(409);
    expect(res.body.error.code).toBe('IDENTITY_IN_USE');
  });
});
