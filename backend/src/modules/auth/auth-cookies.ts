import type { CookieOptions, Response } from 'express';
import { API_PREFIX } from '../../app.setup.js';
import type { Env } from '../../config/env.schema.js';

export const REFRESH_COOKIE = 'csm_rt';
export const GOOGLE_STATE_COOKIE = 'csm_g_state';

type CookieEnv = Pick<Env, 'COOKIE_DOMAIN' | 'COOKIE_SECURE'>;

/**
 * The refresh token lives in an httpOnly cookie that JavaScript cannot read,
 * sent only to /api/v1/auth. SameSite=Lax is enough because the store and the API share
 * one site (vysengchhay.shop / api.vysengchhay.shop; localhost:3000 / localhost:4000).
 */
function refreshCookieOptions(env: CookieEnv): CookieOptions {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    domain: env.COOKIE_DOMAIN,
    path: `/${API_PREFIX}/auth`,
  };
}

export function setRefreshCookie(res: Response, env: CookieEnv, token: string, expiresAt: Date) {
  res.cookie(REFRESH_COOKIE, token, { ...refreshCookieOptions(env), expires: expiresAt });
}

export function clearRefreshCookie(res: Response, env: CookieEnv) {
  res.clearCookie(REFRESH_COOKIE, refreshCookieOptions(env));
}

/** Binds the Google login to this browser (prevents login CSRF). Lax: survives the redirect back. */
export function googleStateCookieOptions(env: CookieEnv): CookieOptions {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    path: `/${API_PREFIX}/auth/google`,
    maxAge: 10 * 60 * 1000,
  };
}
