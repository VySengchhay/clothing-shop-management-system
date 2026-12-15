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

  it('production needs HTTPS, secure cookies, no localhost, live payments; Swagger off', () => {
    const prod = {
      ...base,
      NODE_ENV: 'production',
      APP_URL: 'https://api.vysengchhay.shop',
      FRONTEND_URL: 'https://vysengchhay.shop',
      CORS_ORIGINS: 'https://vysengchhay.shop',
      COOKIE_SECURE: 'true',
      BAKONG_MODE: 'live',
      BAKONG_ACCOUNT_ID: 'shop@aclb',
      BAKONG_API_TOKEN: 'token',
    };
    const env = validateEnv(prod);
    expect(env.SWAGGER_ENABLED).toBe(false);
    expect(validateEnv({ ...prod, SWAGGER_ENABLED: 'true' }).SWAGGER_ENABLED).toBe(true);

    expect(() => validateEnv({ ...prod, BAKONG_MODE: 'mock' })).toThrow(
      /mock.*not allowed in production/,
    );
    expect(() => validateEnv({ ...prod, COOKIE_SECURE: 'false' })).toThrow(/COOKIE_SECURE/);
    expect(() => validateEnv({ ...prod, APP_URL: 'http://api.vysengchhay.shop' })).toThrow(
      /APP_URL/,
    );
    expect(() => validateEnv({ ...prod, CORS_ORIGINS: 'http://localhost:3000' })).toThrow(
      /CORS_ORIGINS/,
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

  it('treats KEY= (empty) as not set', () => {
    const env = validateEnv({ ...base, TELEGRAM_BOT_TOKEN: '', S3_BUCKET: ' ', SHOP_NAME: '' });
    expect(env.TELEGRAM_BOT_TOKEN).toBeUndefined();
    expect(env.S3_BUCKET).toBeUndefined();
    expect(env.SHOP_NAME).toBe('Clothing Shop');
    expect(() => validateEnv({ ...base, DATABASE_URL: '' })).toThrow(/DATABASE_URL/);
  });

  it('KEY= is not set: removed from process.env too, so ConfigService never returns ""', () => {
    process.env.S3_PUBLIC_BASE_URL = '';
    process.env.SHOP_HOURS = '  ';
    const env = validateEnv({ ...base, S3_PUBLIC_BASE_URL: '', SHOP_HOURS: '  ' });
    expect(env.S3_PUBLIC_BASE_URL).toBeUndefined();
    expect(process.env.S3_PUBLIC_BASE_URL).toBeUndefined();
    expect(process.env.SHOP_HOURS).toBeUndefined();
  });
});
