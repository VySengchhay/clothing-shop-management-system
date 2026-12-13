import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { CurrentUser, Public } from '../../../common/auth/auth.decorators.js';
import { AppError } from '../../../common/errors/app-error.js';
import { RawResponse } from '../../../common/interceptors/response-envelope.interceptor.js';
import type { Env } from '../../../config/env.schema.js';
import { setRefreshCookie } from '../auth-cookies.js';
import { AuthService, type Session } from '../auth.service.js';
import { safeReturnTo } from '../return-to.js';
import { TelegramLoginError, TelegramLoginService } from './telegram-login.service.js';
import { RateLimit } from '../../../common/http/rate-limit.decorator.js';

/** Widget fields as received; extra fields are kept because the signature covers them. */
const telegramBodySchema = z.looseObject({}).transform((value) => value as Record<string, unknown>);

const STATUS_BY_CODE: Record<TelegramLoginError['code'], HttpStatus> = {
  TELEGRAM_NOT_CONFIGURED: HttpStatus.SERVICE_UNAVAILABLE,
  TELEGRAM_INVALID: HttpStatus.UNAUTHORIZED,
  TELEGRAM_EXPIRED: HttpStatus.UNAUTHORIZED,
  TELEGRAM_REPLAYED: HttpStatus.UNAUTHORIZED,
};

/**
 * Two ways to use the Telegram Login Widget (https://core.telegram.org/widgets/login):
 *
 * A. Redirect (simplest, same as Google): the widget's data-auth-url is
 *      https://api.vysengchhay.shop/api/v1/auth/telegram/callback?returnTo=/checkout
 *    Telegram sends the browser there; we set the refresh cookie and redirect to
 *    FRONTEND_URL/auth/callback?returnTo=… (or /login?error=…).
 *
 * B. JavaScript callback: the widget's data-onauth gives the frontend the data, which it POSTs
 *    to /api/v1/auth/telegram (credentials: 'include'). Answer: a session, plus the cookie.
 *
 * The bot's domain must be set with @BotFather /setdomain — the widget does not work on localhost.
 */
@ApiTags('auth')
@Controller('auth/telegram')
export class TelegramAuthController {
  private readonly logger = new Logger(TelegramAuthController.name);
  private readonly env: Pick<Env, 'FRONTEND_URL' | 'COOKIE_DOMAIN' | 'COOKIE_SECURE'>;

  constructor(
    private readonly telegram: TelegramLoginService,
    private readonly auth: AuthService,
    config: ConfigService<Env, true>,
  ) {
    this.env = {
      FRONTEND_URL: config.get('FRONTEND_URL', { infer: true }),
      COOKIE_DOMAIN: config.get('COOKIE_DOMAIN', { infer: true }),
      COOKIE_SECURE: config.get('COOKIE_SECURE', { infer: true }),
    };
  }

  /** What the frontend needs to render the widget. */
  @Public()
  @Get('config')
  @ApiOperation({ summary: 'Telegram widget settings (bot username)' })
  config() {
    return { enabled: this.telegram.enabled, botUsername: this.telegram.botUsername ?? null };
  }

  @Public()
  @RawResponse()
  @RateLimit('auth')
  @Get('callback')
  @ApiOperation({ summary: 'Telegram widget redirects here (browser redirect)' })
  async callback(@Req() req: Request, @Res() res: Response) {
    const query = new URLSearchParams(req.originalUrl.split('?')[1] ?? '');
    const returnTo = safeReturnTo(query.get('returnTo'));
    query.delete('returnTo'); // ours, not Telegram's: not part of the signed data

    try {
      const identity = await this.telegram.verify(Object.fromEntries(query));
      const { refresh } = await this.auth.signInWithIdentity(identity, {
        userAgent: req.header('user-agent'),
        ip: req.ip,
      });
      setRefreshCookie(res, this.env, refresh.token, refresh.expiresAt);
      const target = new URL('/auth/callback', this.env.FRONTEND_URL);
      target.searchParams.set('returnTo', returnTo);
      return res.redirect(302, target.href);
    } catch (error) {
      const code = this.failureCode(error);
      const target = new URL('/login', this.env.FRONTEND_URL);
      target.searchParams.set('error', code);
      return res.redirect(302, target.href);
    }
  }

  @Public()
  @RateLimit('auth')
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign in with Telegram widget data (JavaScript callback)' })
  async signIn(
    @Body({ schema: telegramBodySchema }) body: Record<string, unknown>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Session> {
    const identity = await this.verifyOrThrow(body);
    const client = { userAgent: req.header('user-agent'), ip: req.ip };
    const { refresh } = await this.auth.signInWithIdentity(identity, client);
    // Spend the new token right away to hand back an access token too.
    const { session, refresh: rotated } = await this.auth.refresh(refresh.token, client);
    setRefreshCookie(res, this.env, rotated.token, rotated.expiresAt);
    res.setHeader('Cache-Control', 'no-store');
    return session;
  }

  /** Adds Telegram as a second way to sign in to the current account (e.g. staff using Google). */
  @RateLimit('auth')
  @Post('link')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Link a Telegram account to the signed-in user' })
  async link(
    @CurrentUser('id') userId: string,
    @Body({ schema: telegramBodySchema }) body: Record<string, unknown>,
  ): Promise<void> {
    const identity = await this.verifyOrThrow(body);
    await this.auth.linkIdentity(userId, identity);
  }

  private async verifyOrThrow(raw: Record<string, unknown>) {
    try {
      return await this.telegram.verify(raw);
    } catch (error) {
      if (error instanceof TelegramLoginError) {
        throw new AppError(error.code, error.message, STATUS_BY_CODE[error.code]);
      }
      throw error;
    }
  }

  /** error: expired | account_disabled | telegram_failed */
  private failureCode(error: unknown): string {
    if (error instanceof TelegramLoginError) {
      this.logger.warn({ code: error.code }, error.message);
      return error.code === 'TELEGRAM_EXPIRED' || error.code === 'TELEGRAM_REPLAYED'
        ? 'expired'
        : 'telegram_failed';
    }
    if (error instanceof AppError && error.code === 'ACCOUNT_DISABLED') {
      return 'account_disabled';
    }
    this.logger.error(error instanceof Error ? error.stack : String(error));
    return 'telegram_failed';
  }
}
