import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';

describe('Health & HTTP conventions (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health answers 200 without touching dependencies', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('GET /ready reports PostgreSQL and Redis as up', async () => {
    const res = await request(app.getHttpServer()).get('/ready').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.info.database.status).toBe('up');
    expect(res.body.info.redis.status).toBe('up');
  });

  it('unknown routes use the standard error body with a request id', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/does-not-exist').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.requestId).toBe(res.headers['x-request-id']);
  });

  it('reuses a safe incoming X-Request-Id and replaces an unsafe one', async () => {
    const safe = await request(app.getHttpServer())
      .get('/health')
      .set('X-Request-Id', 'lb-abc.123');
    expect(safe.headers['x-request-id']).toBe('lb-abc.123');

    const unsafe = await request(app.getHttpServer())
      .get('/health')
      .set('X-Request-Id', 'bad id <script>');
    expect(unsafe.headers['x-request-id']).not.toBe('bad id <script>');
  });

  it('the Swagger document builds and lists every module', async () => {
    const res = await request(app.getHttpServer()).get('/docs/json').expect(200);
    const tags = new Set(
      Object.values(res.body.paths as Record<string, Record<string, { tags?: string[] }>>).flatMap(
        (methods) => Object.values(methods).flatMap((op) => op.tags ?? []),
      ),
    );
    for (const tag of [
      'auth',
      'health',
      'store',
      'admin: users',
      'admin: catalog',
      'admin: inventory',
      'admin: customers',
      'admin: POS',
      'admin: orders',
      'admin: reports',
      'admin: audit',
      'me',
    ]) {
      expect(tags).toContain(tag);
    }
    expect(res.body.components.schemas.ErrorResponse).toBeDefined();
    const checkout = res.body.paths['/api/v1/me/checkout'].post;
    expect(Object.keys(checkout.responses)).toEqual(
      expect.arrayContaining(['401', '429', 'default']),
    );
  });

  it('only allows configured CORS origins', async () => {
    const allowed = await request(app.getHttpServer())
      .get('/health')
      .set('Origin', 'http://localhost:3000');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const blocked = await request(app.getHttpServer())
      .get('/health')
      .set('Origin', 'https://evil.example');
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });
});
