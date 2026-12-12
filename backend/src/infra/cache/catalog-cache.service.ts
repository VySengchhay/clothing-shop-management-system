import { Inject, Injectable, Logger } from '@nestjs/common';
import { Redis } from 'ioredis';
import { createHash } from 'node:crypto';
import { REDIS } from '../redis/redis.module.js';

const VERSION_KEY = 'cache:catalog:version';
const TTL_SECONDS = 300;

/**
 * Cache for the public store pages (category tree, product lists, product pages).
 *
 * Every key contains a "catalog version". Any change to categories, products, variants, prices
 * or stock calls `invalidate()`, which bumps the version: all old entries are ignored at once
 * (and expire on their own), on every VM. If Redis is down the store still works, uncached.
 */
@Injectable()
export class CatalogCacheService {
  private readonly logger = new Logger(CatalogCacheService.name);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async getOrSet<T>(name: string, params: unknown, load: () => Promise<T>): Promise<T> {
    let key: string | null = null;
    try {
      const version = (await this.redis.get(VERSION_KEY)) ?? '0';
      const hash = createHash('sha1')
        .update(JSON.stringify(params ?? null))
        .digest('hex');
      key = `cache:catalog:v${version}:${name}:${hash}`;
      const hit = await this.redis.get(key);
      if (hit !== null) return JSON.parse(hit) as T;
    } catch (error) {
      this.logger.warn(`Cache read failed: ${(error as Error).message}`);
    }

    const value = await load();
    if (key) {
      this.redis
        .set(key, JSON.stringify(value), 'EX', TTL_SECONDS)
        .catch((error: Error) => this.logger.warn(`Cache write failed: ${error.message}`));
    }
    return value;
  }

  async invalidate(): Promise<void> {
    try {
      await this.redis.incr(VERSION_KEY);
    } catch (error) {
      // Entries expire after TTL_SECONDS anyway.
      this.logger.warn(`Cache invalidation failed: ${(error as Error).message}`);
    }
  }
}
