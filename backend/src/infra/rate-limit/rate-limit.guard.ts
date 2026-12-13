import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { RATE_LIMIT, type RateLimitRule } from '../../common/http/rate-limit.decorator.js';
import type { Env } from '../../config/env.schema.js';
import { RateLimitService } from './rate-limit.service.js';

/**
 * Global guard, after the auth guard (so limits can be per user) and before the roles guard.
 * Sends RateLimit-Limit / -Remaining / -Reset headers; over the limit: 429 RATE_LIMITED
 * with Retry-After.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly enabled: boolean;
  private readonly defaultRule: RateLimitRule;

  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimitService,
    config: ConfigService<Env, true>,
  ) {
    this.enabled = config.get('RATE_LIMIT_ENABLED', { infer: true });
    this.defaultRule = {
      name: 'default',
      limit: config.get('RATE_LIMIT_PER_MINUTE', { infer: true }),
      windowSeconds: 60,
      by: 'user',
    };
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.enabled || context.getType() !== 'http') return true;
    const rule = this.reflector.getAllAndOverride<RateLimitRule | false | undefined>(RATE_LIMIT, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (rule === false) return true;
    const { name, limit, windowSeconds, by } = rule ?? this.defaultRule;

    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    const who = by === 'user' && req.user ? `u:${req.user.id}` : `ip:${req.ip ?? 'unknown'}`;

    const result = await this.limiter.hit(`${name}:${who}`, windowSeconds * 1000);
    if (!result) return true;

    res.setHeader('RateLimit-Limit', limit);
    res.setHeader('RateLimit-Remaining', Math.max(0, limit - result.count));
    res.setHeader('RateLimit-Reset', result.resetSeconds);
    if (result.count > limit) {
      res.setHeader('Retry-After', result.resetSeconds);
      throw new AppError(
        'RATE_LIMITED',
        `Too many requests. Please try again in ${result.resetSeconds} seconds.`,
        HttpStatus.TOO_MANY_REQUESTS,
        { retryAfter: result.resetSeconds },
      );
    }
    return true;
  }
}
