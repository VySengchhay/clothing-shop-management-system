import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessTokenService } from './access-token.service.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { GoogleAuthController } from './google/google-auth.controller.js';
import { GoogleOidcService } from './google/google-oidc.service.js';
import { AuthGuard } from './guards/auth.guard.js';
import { RateLimitGuard } from '../../infra/rate-limit/rate-limit.guard.js';
import { RolesGuard } from './guards/roles.guard.js';
import { RefreshTokenService } from './refresh-token.service.js';
import { TelegramAuthController } from './telegram/telegram-auth.controller.js';
import { TelegramLoginService } from './telegram/telegram-login.service.js';

@Module({
  controllers: [GoogleAuthController, TelegramAuthController, AuthController],
  providers: [
    AccessTokenService,
    RefreshTokenService,
    AuthService,
    GoogleOidcService,
    TelegramLoginService,
    // Global guards run in this order: who are you (401) → not too often (429) → are you
    // allowed (403). The rate limit needs the user, and counts forbidden attempts too.
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [AuthService, AccessTokenService, RefreshTokenService],
})
export class AuthModule {}
