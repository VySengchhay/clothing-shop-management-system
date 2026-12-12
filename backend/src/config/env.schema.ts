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

  /** The shop's time zone: order numbers (ORD-YYYYMMDD-…) and daily reports use the local day. */
  SHOP_TIMEZONE: z.string().default('Asia/Phnom_Penh'),

  /** Minutes an online order holds its items while the customer pays (default 15). */
  CHECKOUT_HOLD_MINUTES: z.coerce.number().int().min(5).max(60).default(15),
  /** Unpaid online orders one customer may have at the same time (stops hoarding stock). */
  MAX_PENDING_ORDERS_PER_CUSTOMER: z.coerce.number().int().min(1).max(10).default(2),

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

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment variables:\n${problems}`);
  }
  return result.data;
}
