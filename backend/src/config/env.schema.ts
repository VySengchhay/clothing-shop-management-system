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

  SWAGGER_ENABLED: bool.default(true),
  LOG_JSON: bool.default(false),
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
