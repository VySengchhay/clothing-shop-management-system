import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Redis } from 'ioredis';
import request from 'supertest';

// Every other e2e file turns limits off. This file turns them on with a small default,
// before the app (and its config) is loaded — hence the dynamic imports below.
process.env.RATE_LIMIT_ENABLED = 'true';
process.env.RATE_LIMIT_PER_MINUTE = '12';

describe('Rate limits (e2e)', () => {
  let app: NestExpressApplication;
  let redis: Redis;
  const api = () => request(app.getHttpServer());

  async function clearCounters() {
    const keys = await redis.keys('rl:*');
    if (keys.length) await redis.del(...keys);
  }

  beforeAll(async () => {
    const { createTestApp } = await import('./helpers/app.js');
    const { REDIS } = await import('../src/infra/redis/redis.module.js');
    app = await createTestApp();
    redis = app.get(REDIS);
  });
  beforeEach(clearCounters);
  afterAll(async () => {
    await clearCounters();
    await app.close();
  });

  it('allows the default number per minute, then answers 429 with Retry-After', async () => {
    for (let i = 1; i <= 12; i++) {
      const res = await api().get('/api/v1/store/categories').expect(200);
      expect(res.headers['ratelimit-limit']).toBe('12');
      expect(res.headers['ratelimit-remaining']).toBe(String(12 - i));
    }
    const blocked = await api().get('/api/v1/store/products').expect(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(blocked.body.requestId).toBeDefined();
    const retryAfter = Number(blocked.headers['retry-after']);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
    expect(blocked.body.error.details.retryAfter).toBe(retryAfter);
  });

  it('sign-in routes have their own, per-IP limit (20 per minute)', async () => {
    for (let i = 0; i < 20; i++) {
      await api().post('/api/v1/auth/refresh').expect(401); // no cookie, still counted
    }
    const blocked = await api().post('/api/v1/auth/refresh').expect(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    // The auth bucket is separate from the default one.
    await api().get('/api/v1/store/categories').expect(200);
  });

  it('health probes are never limited', async () => {
    for (let i = 0; i < 20; i++) await api().get('/health').expect(200);
  });

  it('keeps working (without limits) if Redis cannot answer', async () => {
    const { RateLimitService } = await import('../src/infra/rate-limit/rate-limit.service.js');
    const limiter = app.get(RateLimitService);
    const spy = vi
      .spyOn(redis, 'eval')
      .mockRejectedValue(new Error('Connection is closed.') as never);
    try {
      expect(await limiter.hit('x', 1000)).toBeNull();
      for (let i = 0; i < 15; i++) await api().get('/api/v1/store/categories').expect(200);
    } finally {
      spy.mockRestore();
    }
  });
});
