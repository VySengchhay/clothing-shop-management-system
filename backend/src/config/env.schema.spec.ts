import { validateEnv } from './env.schema.js';

const base = {
  APP_URL: 'http://localhost:4000',
  FRONTEND_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'x'.repeat(40),
};

describe('validateEnv', () => {
  it('accepts a minimal development setup (mock payments)', () => {
    const env = validateEnv(base);
    expect(env).toMatchObject({
      BAKONG_MODE: 'mock',
      PORT: 4000,
      SHOP_TIMEZONE: 'Asia/Phnom_Penh',
    });
  });

  it('refuses mock payments in production', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production' })).toThrow(
      /mock.*not allowed in production/,
    );
  });

  it('live mode needs the account and a token or the registered email', () => {
    expect(() => validateEnv({ ...base, BAKONG_MODE: 'live' })).toThrow(/BAKONG_ACCOUNT_ID/);
    expect(() =>
      validateEnv({ ...base, BAKONG_MODE: 'live', BAKONG_ACCOUNT_ID: 'shop@aclb' }),
    ).toThrow(/BAKONG_API_TOKEN or BAKONG_API_EMAIL/);
    expect(
      validateEnv({
        ...base,
        BAKONG_MODE: 'live',
        BAKONG_ACCOUNT_ID: 'shop@aclb',
        BAKONG_API_EMAIL: 'me@example.com',
      }).BAKONG_MODE,
    ).toBe('live');
  });

  it('checks the Bakong account format and the JWT secret length', () => {
    expect(() => validateEnv({ ...base, BAKONG_ACCOUNT_ID: 'not an account' })).toThrow(
      /BAKONG_ACCOUNT_ID/,
    );
    expect(() => validateEnv({ ...base, JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
  });
});
