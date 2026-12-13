import { Controller, Get, Inject, Injectable } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { HealthCheck, HealthCheckService, HealthIndicatorService } from '@nestjs/terminus';
import { Redis } from 'ioredis';
import { Public } from '../../common/auth/auth.decorators.js';
import { RawResponse } from '../../common/interceptors/response-envelope.interceptor.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { REDIS } from '../../infra/redis/redis.module.js';
import { SkipRateLimit } from '../../common/http/rate-limit.decorator.js';

@Injectable()
export class DependencyHealthIndicators {
  constructor(
    private readonly indicators: HealthIndicatorService,
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  database() {
    return this.indicators
      .check('database')
      .attempt(async () => {
        await this.prisma.$queryRaw`SELECT 1`;
      })
      .withTimeout('2s');
  }

  redisPing() {
    return this.indicators
      .check('redis')
      .attempt(async () => {
        await this.redis.ping();
      })
      .withTimeout('2s');
  }
}

/**
 * Not under /api/v1, so the load balancer can call them directly.
 * - GET /health: the process is up (liveness). Never touches dependencies.
 * - GET /ready:  PostgreSQL and Redis answer (readiness). 503 when not.
 */
@ApiTags('health')
@Public()
@RawResponse()
@SkipRateLimit()
@Controller()
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly deps: DependencyHealthIndicators,
  ) {}

  @Get('health')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([() => this.deps.database(), () => this.deps.redisPing()]);
  }
}
