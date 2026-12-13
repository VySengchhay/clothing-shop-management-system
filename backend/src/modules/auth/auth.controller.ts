import { Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { CurrentUser, Public } from '../../common/auth/auth.decorators.js';
import { AppError } from '../../common/errors/app-error.js';
import type { Env } from '../../config/env.schema.js';
import { clearRefreshCookie, REFRESH_COOKIE, setRefreshCookie } from './auth-cookies.js';
import { AuthService, type Session } from './auth.service.js';
import { RateLimit } from '../../common/http/rate-limit.decorator.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  private readonly cookieEnv: Pick<Env, 'COOKIE_DOMAIN' | 'COOKIE_SECURE'>;

  constructor(
    private readonly auth: AuthService,
    config: ConfigService<Env, true>,
  ) {
    this.cookieEnv = {
      COOKIE_DOMAIN: config.get('COOKIE_DOMAIN', { infer: true }),
      COOKIE_SECURE: config.get('COOKIE_SECURE', { infer: true }),
    };
  }

  /**
   * Uses the httpOnly refresh cookie to get a new access token (and rotates the cookie).
   * Call it after login, on page load, and when an API call answers 401 TOKEN_EXPIRED.
   * The frontend must send `credentials: 'include'`.
   */
  @Public()
  @RateLimit('auth')
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get a new access token from the refresh-token cookie' })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<Session> {
    const token = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (!token) {
      throw new AppError('INVALID_REFRESH_TOKEN', 'Please sign in.', HttpStatus.UNAUTHORIZED);
    }
    try {
      const { session, refresh } = await this.auth.refresh(token, {
        userAgent: req.header('user-agent'),
        ip: req.ip,
      });
      setRefreshCookie(res, this.cookieEnv, refresh.token, refresh.expiresAt);
      res.setHeader('Cache-Control', 'no-store');
      return session;
    } catch (error) {
      clearRefreshCookie(res, this.cookieEnv);
      throw error;
    }
  }

  /** Signs out this browser. Always succeeds. */
  @Public()
  @RateLimit('auth')
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Sign out on this device' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE] as string | undefined);
    clearRefreshCookie(res, this.cookieEnv);
  }

  /** Signs out every device of the current user. */
  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Sign out on all devices' })
  async logoutAll(
    @CurrentUser('id') userId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logoutEverywhere(userId);
    clearRefreshCookie(res, this.cookieEnv);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'The signed-in user' })
  me(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }
}
