import { z } from 'zod';

const csv = z.string().transform((value) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
);

const bool = z.stringbool();

/**
 * Every environment variable the API reads. The app refuses to start when one is missing or invalid.
 * Keep `.env.example` in sync with this file.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),

  /** Public URL of this API, e.g. https://api.vysengchhay.shop */
  APP_URL: z.url(),
  /** Public URL of the Nuxt frontend, e.g. https://vysengchhay.shop */
  FRONTEND_URL: z.url(),
  /** Comma-separated list of origins allowed to call the API from a browser. */
  CORS_ORIGINS: csv,
  /** Number of proxies in front of the API (1 behind the GCP load balancer). */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),

  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),

  // ── Payments: Bakong KHQR ─────────────────────────────────
  /** mock: no real money, a test button marks QRs as paid. live: real Bakong API. */
  BAKONG_MODE: z.enum(['mock', 'live']).default('mock'),
  /** Where the money goes, e.g. yourname@aclb (needed for live). */
  BAKONG_ACCOUNT_ID: z
    .string()
    .trim()
    .regex(/^[\w.-]+@[\w]+$/, 'looks like name@bank')
    .max(32)
    .optional()
    .or(z.literal('').transform(() => undefined)),
  /** Shown in the customer's banking app (max 25 characters). */
  BAKONG_MERCHANT_NAME: z.string().trim().min(1).max(25).default('Clothing Shop'),
  BAKONG_MERCHANT_CITY: z.string().trim().min(1).max(15).default('Phnom Penh'),
  BAKONG_API_URL: z.url().default('https://api-bakong.nbc.gov.kh'),
  /** Token from https://api-bakong.nbc.gov.kh/register (expires; renewed with BAKONG_API_EMAIL). */
  BAKONG_API_TOKEN: z.string().optional(),
  /** The email registered with Bakong: lets the API renew an expired token by itself. */
  BAKONG_API_EMAIL: z
    .email()
    .optional()
    .or(z.literal('').transform(() => undefined)),
  /** Keep checking a QR this long after its order expired, to catch customers who pay late. */
  PAYMENT_LATE_GRACE_MINUTES: z.coerce.number().int().min(0).max(1440).default(60),
  /** Background jobs (payment checks, order expiry). Tests turn them off. */
  JOBS_ENABLED: bool.default(true),

  /** The shop's time zone: order numbers (ORD-YYYYMMDD-…) and daily reports use the local day. */
  SHOP_TIMEZONE: z.string().default('Asia/Phnom_Penh'),

  /** Minutes an online order holds its items while the customer pays (default 15). */
  CHECKOUT_HOLD_MINUTES: z.coerce.number().int().min(5).max(60).default(15),
  /** Unpaid online orders one customer may have at the same time (stops hoarding stock). */
  MAX_PENDING_ORDERS_PER_CUSTOMER: z.coerce.number().int().min(1).max(10).default(2),
  /** A paid online order not picked up after this many days is shown as overdue to staff. */
  PICKUP_OVERDUE_DAYS: z.coerce.number().int().min(1).max(60).default(7),

  // ── Shop details on receipts and the home page ───────────
  SHOP_NAME: z.string().trim().min(1).max(60).default('Clothing Shop'),
  SHOP_ADDRESS: z.string().trim().max(200).optional(),
  SHOP_PHONE: z.string().trim().max(30).optional(),
  /** Pickup hours shown on the home page, e.g. "Every day 9:00–20:00". */
  SHOP_HOURS: z.string().trim().max(100).optional(),
  RECEIPT_FOOTER: z.string().trim().max(200).default('Thank you for shopping with us!'),

  /** Limits per user/IP in Redis (see common/http/rate-limit.decorator.ts). Tests turn it off. */
  RATE_LIMIT_ENABLED: bool.default(true),
  /** Default requests per minute for one user (or one IP when signed out). */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(10).max(10_000).default(300),

  SWAGGER_ENABLED: bool.default(true),
  LOG_JSON: bool.default(false),

  // ── Auth: our own tokens ──────────────────────────────────
  /** HS256 key for access tokens, at least 32 characters (`openssl rand -base64 48`). */
  JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters'),
  /** Access token lifetime in seconds (default 15 minutes). */
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  /** Refresh token lifetime in days (default 30). */
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  /** Cookie domain, e.g. .vysengchhay.shop in production. Empty locally. */
  COOKIE_DOMAIN: z
    .string()
    .optional()
    .transform((value) => value || undefined),
  /** true in production (HTTPS only cookies). */
  COOKIE_SECURE: bool.default(false),

  // ── Auth: Google (OAuth2 + OpenID Connect) ────────────────
  // Optional so the API can run without them; /auth/google answers 503 until they are set.
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  /** Must match an "Authorized redirect URI" of the Google OAuth client exactly. */
  GOOGLE_REDIRECT_URI: z.url().optional(),

  // ── Auth: Telegram Login Widget ───────────────────────────
  // Optional; /auth/telegram answers 503 until set. Token from @BotFather (keep secret).
  TELEGRAM_BOT_TOKEN: z
    .string()
    .regex(/^\d+:[\w-]+$/, 'must look like 123456:ABC-xyz (from @BotFather)')
    .optional(),
  /** The bot's username without @, used by the frontend widget. */
  TELEGRAM_BOT_USERNAME: z.string().optional(),
  /** Telegram login data older than this is refused (seconds, default 1 hour). */
  TELEGRAM_AUTH_MAX_AGE_SECONDS: z.coerce.number().int().min(60).max(86_400).default(3600),

  // ── File storage: AWS S3 (production) or RustFS (local, S3-compatible) ──
  // Optional so the API runs without storage; uploads answer 503 until S3_BUCKET is set.
  S3_BUCKET: z.string().min(3).optional(),
  S3_REGION: z.string().default('us-east-1'),
  /** Only for S3-compatible servers (RustFS): e.g. http://storage:9000. Empty for AWS. */
  S3_ENDPOINT: z
    .url()
    .optional()
    .or(z.literal('').transform(() => undefined)),
  /** The same server as the browser reaches it, for signed image links (http://localhost:9000). */
  S3_PRESIGN_ENDPOINT: z
    .url()
    .optional()
    .or(z.literal('').transform(() => undefined)),
  /** Empty on AWS when the VM uses its own credentials (role / instance profile). */
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  /** true for RustFS/MinIO (http://host/bucket/key), false for AWS. */
  S3_FORCE_PATH_STYLE: bool.default(false),
  /**
   * Public base URL for images, e.g. https://cdn.vysengchhay.shop (CloudFront in front of the bucket).
   * Empty: images are served through /api/v1/media/... with short-lived signed links.
   */
  S3_PUBLIC_BASE_URL: z
    .url()
    .optional()
    .or(z.literal('').transform(() => undefined)),
});

export type Env = z.infer<typeof envSchema>;

/** Rules that involve several variables at once. */
function crossCheck(env: Env): string[] {
  const problems: string[] = [];
  if (env.BAKONG_MODE === 'live') {
    if (!env.BAKONG_ACCOUNT_ID) problems.push('BAKONG_ACCOUNT_ID: required when BAKONG_MODE=live');
    if (!env.BAKONG_API_TOKEN && !env.BAKONG_API_EMAIL) {
      problems.push('BAKONG_API_TOKEN or BAKONG_API_EMAIL: required when BAKONG_MODE=live');
    }
  }
  if (env.NODE_ENV === 'production') {
    if (env.BAKONG_MODE === 'mock') {
      problems.push(
        'BAKONG_MODE: "mock" is not allowed in production (anyone could fake a payment)',
      );
    }
    if (!env.COOKIE_SECURE) {
      problems.push('COOKIE_SECURE: must be true in production (the login cookie needs HTTPS)');
    }
    for (const key of ['APP_URL', 'FRONTEND_URL'] as const) {
      if (!env[key].startsWith('https://'))
        problems.push(`${key}: must start with https:// in production`);
    }
    if (env.CORS_ORIGINS.some((origin) => /localhost|127\.0\.0\.1/.test(origin))) {
      problems.push('CORS_ORIGINS: localhost is not allowed in production');
    }
  }
  return problems;
}

export function validateEnv(input: Record<string, unknown>): Env {
  // "KEY=" in an env file means "not set": optional settings fall back to their default,
  // required ones are reported as missing.
  const isEmpty = (value: unknown) => typeof value === 'string' && value.trim() === '';
  const raw = Object.fromEntries(Object.entries(input).filter(([, value]) => !isEmpty(value)));
  // Also take them out of process.env: ConfigService.get() falls back to process.env for keys
  // the validated config does not have, and would hand back "" (e.g. S3_PUBLIC_BASE_URL= made
  // every image URL relative, so photos did not load).
  for (const [key, value] of Object.entries(input)) {
    if (isEmpty(value) && process.env[key] === value) delete process.env[key];
  }
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment variables:\n${problems}`);
  }
  // Swagger shows every endpoint: off in production unless asked for explicitly.
  if (result.data.NODE_ENV === 'production' && raw.SWAGGER_ENABLED === undefined) {
    result.data.SWAGGER_ENABLED = false;
  }
  const crossProblems = crossCheck(result.data);
  if (crossProblems.length > 0) {
    throw new Error(
      `Invalid environment variables:\n${crossProblems.map((p) => `  - ${p}`).join('\n')}`,
    );
  }
  return result.data;
}
