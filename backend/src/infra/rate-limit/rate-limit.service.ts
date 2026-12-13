import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS } from '../redis/redis.module.js';

/** Count + start the window on the first hit, atomically. Returns [count, ms left]. */
const HIT_SCRIPT = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[1]); ttl = tonumber(ARGV[1]) end
return {n, ttl}`;

export interface RateLimitResult {
  count: number;
  /** Seconds until the counter starts again. */
  resetSeconds: number;
}

/**
 * Fixed-window counters in Redis, shared by every API server behind the load balancer.
 * If Redis is down, requests are allowed (the shop keeps selling) and a warning is logged.
 */
@Injectable()
export class RateLimitService {
  private readonly logger = new Logger(RateLimitService.name);
  private lastWarning = 0;

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async hit(key: string, windowMs: number): Promise<RateLimitResult | null> {
    try {
      const [count, ttl] = (await this.redis.eval(HIT_SCRIPT, 1, `rl:${key}`, windowMs)) as [
        number,
        number,
      ];
      return { count, resetSeconds: Math.max(1, Math.ceil(ttl / 1000)) };
    } catch (error) {
      if (Date.now() - this.lastWarning > 60_000) {
        this.lastWarning = Date.now();
        this.logger.warn(
          { err: (error as Error).message },
          'Rate limit skipped: Redis unavailable',
        );
      }
      return null;
    }
  }
}
