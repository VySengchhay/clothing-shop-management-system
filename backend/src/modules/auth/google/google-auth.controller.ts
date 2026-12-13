import { Controller, Get, Logger, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../../../common/auth/auth.decorators.js';
import { RawResponse } from '../../../common/interceptors/response-envelope.interceptor.js';
import type { Env } from '../../../config/env.schema.js';
import { AppError } from '../../../common/errors/app-error.js';
import {
  GOOGLE_STATE_COOKIE,
  googleStateCookieOptions,
  setRefreshCookie,
} from '../auth-cookies.js';
import { AuthService } from '../auth.service.js';
import { safeReturnTo } from '../return-to.js';
import { GoogleLoginError, GoogleOidcService } from './google-oidc.service.js';
import { RateLimit } from '../../../common/http/rate-limit.decorator.js';

/**
 * Browser flow (full-page redirects, not fetch):
 *   1. Frontend links to  GET /api/v1/auth/google?returnTo=/checkout
 *   2. We redirect to Google; the user picks an account
 *   3. Google redirects to GET /api/v1/auth/google/callback?code=…&state=…
 *   4. We set the refresh-token cookie and redirect to  FRONTEND_URL/auth/callback?returnTo=/checkout
 *   5. The frontend calls POST /api/v1/auth/refresh to get an access token
 * On failure step 4 goes to FRONTEND_URL/login?error=<code>.
 */
@ApiTags('auth')
@Public()
@RawResponse()
@RateLimit('auth')
@Controller('auth/google')
export class GoogleAuthController {
  private readonly logger = new Logger(GoogleAuthController.name);
  private readonly env: Pick<Env, 'FRONTEND_URL' | 'COOKIE_DOMAIN' | 'COOKIE_SECURE'>;

  constructor(
    private readonly google: GoogleOidcService,
    private readonly auth: AuthService,
    config: ConfigService<Env, true>,
  ) {
    this.env = {
      FRONTEND_URL: config.get('FRONTEND_URL', { infer: true }),
      COOKIE_DOMAIN: config.get('COOKIE_DOMAIN', { infer: true }),
      COOKIE_SECURE: config.get('COOKIE_SECURE', { infer: true }),
    };
  }

  @Get()
  @ApiOperation({ summary: 'Start "Sign in with Google" (browser redirect)' })
  async start(@Query('returnTo') returnTo: unknown, @Res() res: Response) {
    if (!this.google.enabled) {
      throw new AppError('GOOGLE_NOT_CONFIGURED', 'Google login is not available.', 503);
    }
    const { url, state } = await this.google.start(safeReturnTo(returnTo));
    res.cookie(GOOGLE_STATE_COOKIE, state, googleStateCookieOptions(this.env));
    res.redirect(302, url);
  }

  @Get('callback')
  @ApiOperation({ summary: 'Google redirects here after sign-in (browser redirect)' })
  async callback(@Req() req: Request, @Res() res: Response) {
    const cookieState = req.cookies?.[GOOGLE_STATE_COOKIE] as string | undefined;
    res.clearCookie(GOOGLE_STATE_COOKIE, {
      ...googleStateCookieOptions(this.env),
      maxAge: undefined,
    });

    const query = new URLSearchParams(req.originalUrl.split('?')[1] ?? '');
    if (query.get('error')) {
      // The user pressed "Cancel" on Google's screen, or Google refused.
      return this.fail(res, query.get('error') === 'access_denied' ? 'cancelled' : 'google_failed');
    }

    try {
      const { identity, returnTo } = await this.google.finish(query, cookieState);
      const { refresh } = await this.auth.signInWithIdentity(identity, {
        userAgent: req.header('user-agent'),
        ip: req.ip,
      });
      setRefreshCookie(res, this.env, refresh.token, refresh.expiresAt);

      const target = new URL('/auth/callback', this.env.FRONTEND_URL);
      target.searchParams.set('returnTo', returnTo);
      return res.redirect(302, target.href);
    } catch (error) {
      if (error instanceof GoogleLoginError) {
        this.logger.warn({ code: error.code }, error.message);
        return this.fail(
          res,
          error.code === 'GOOGLE_EMAIL_UNVERIFIED' ? 'email_unverified' : 'expired',
        );
      }
      if (error instanceof AppError && error.code === 'ACCOUNT_DISABLED') {
        return this.fail(res, 'account_disabled');
      }
      this.logger.error(error instanceof Error ? error.stack : String(error));
      return this.fail(res, 'google_failed');
    }
  }

  /** error: cancelled | expired | email_unverified | account_disabled | google_failed */
  private fail(res: Response, error: string) {
    const target = new URL('/login', this.env.FRONTEND_URL);
    target.searchParams.set('error', error);
    res.redirect(302, target.href);
  }
}
