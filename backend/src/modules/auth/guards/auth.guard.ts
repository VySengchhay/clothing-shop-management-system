import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { IS_PUBLIC } from '../../../common/auth/auth.decorators.js';
import { AppError } from '../../../common/errors/app-error.js';
import { AccessTokenService } from '../access-token.service.js';
import { AuthService } from '../auth.service.js';

/**
 * Global guard: every route needs `Authorization: Bearer <access token>` unless @Public().
 * On a @Public() route a valid token is still read, so handlers can personalise answers.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly accessTokens: AccessTokenService,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    const req = context.switchToHttp().getRequest<Request>();
    const header = req.header('authorization');
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;

    if (!token) {
      if (isPublic) return true;
      throw new AppError('UNAUTHORIZED', 'Please sign in.', HttpStatus.UNAUTHORIZED);
    }

    const userId = await this.accessTokens.verify(token);
    const user = userId ? await this.auth.findActiveUser(userId) : null;
    if (!user) {
      if (isPublic) return true;
      // TOKEN_EXPIRED tells the frontend to call POST /auth/refresh and retry once.
      throw new AppError(
        'TOKEN_EXPIRED',
        'Your session expired. Please refresh.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    req.user = user;
    return true;
  }
}
