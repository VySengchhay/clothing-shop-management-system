import { SetMetadata } from '@nestjs/common';

export const RATE_LIMIT = 'http:rateLimit';

export interface RateLimitRule {
  /** Bucket name: routes with the same name share one counter. */
  name: string;
  limit: number;
  windowSeconds: number;
  /** "user": per signed-in user (falls back to IP). "ip": per client IP, even when signed in. */
  by: 'user' | 'ip';
}

/**
 * Stricter limits for routes worth attacking or expensive to run. Everything else gets the
 * default: RATE_LIMIT_PER_MINUTE per user (or per IP when signed out).
 */
export const RATE_LIMITS = {
  /** Sign-in, token refresh, sign-out: slows down token guessing and login floods. */
  auth: { name: 'auth', limit: 20, windowSeconds: 60, by: 'ip' },
  /** Each checkout holds stock for 15 minutes. */
  checkout: { name: 'checkout', limit: 10, windowSeconds: 60, by: 'user' },
  /** Creating a Bakong QR / mock payment. */
  payment: { name: 'payment', limit: 20, windowSeconds: 60, by: 'user' },
  /** The payment page polls every 3 seconds. */
  paymentStatus: { name: 'payment-status', limit: 60, windowSeconds: 60, by: 'user' },
  /** Pickup codes are short: limit guessing even by staff accounts. */
  pickup: { name: 'pickup', limit: 60, windowSeconds: 60, by: 'user' },
  /** Photo uploads are resized on the server (CPU heavy). */
  upload: { name: 'upload', limit: 30, windowSeconds: 60, by: 'user' },
} as const satisfies Record<string, RateLimitRule>;

/** `@RateLimit('checkout')` on a route or controller. */
export const RateLimit = (rule: keyof typeof RATE_LIMITS) =>
  SetMetadata(RATE_LIMIT, RATE_LIMITS[rule]);

/** No limit: health probes, image redirects (a product page loads many). */
export const SkipRateLimit = () => SetMetadata(RATE_LIMIT, false);
