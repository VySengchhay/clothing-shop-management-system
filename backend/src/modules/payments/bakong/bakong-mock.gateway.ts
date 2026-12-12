import { Inject, Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';
import { REDIS } from '../../../infra/redis/redis.module.js';
import type { BakongCheckResult, BakongGateway, BakongTransaction } from './bakong.types.js';

const PAID_TTL_SECONDS = 24 * 60 * 60;

/**
 * Pretend Bakong for development (BAKONG_MODE=mock): no real money.
 * A QR counts as paid once `simulatePaid()` was called for it (the "I paid" test button).
 * Everything else — background checks, stock, pickup code — runs exactly as in live mode.
 * Refused in production by the environment check.
 */
@Injectable()
export class BakongMockGateway implements BakongGateway {
  readonly mode = 'mock' as const;

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async simulatePaid(md5: string, transaction: Omit<BakongTransaction, 'hash'>): Promise<void> {
    const paid: BakongTransaction = { hash: `mock-${md5.slice(0, 16)}`, ...transaction };
    await this.redis.set(`bakong:mock:paid:${md5}`, JSON.stringify(paid), 'EX', PAID_TTL_SECONDS);
  }

  async checkByMd5(md5: string): Promise<BakongCheckResult> {
    const raw = await this.redis.get(`bakong:mock:paid:${md5}`);
    return raw
      ? { status: 'PAID', transaction: JSON.parse(raw) as BakongTransaction }
      : { status: 'NOT_PAID' };
  }
}
