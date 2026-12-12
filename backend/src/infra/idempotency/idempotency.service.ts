import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';
import { z } from 'zod';
import { AppError } from '../../common/errors/app-error.js';
import { REDIS } from '../redis/redis.module.js';

const TTL_SECONDS = 24 * 60 * 60;
const IN_PROGRESS = 'in-progress';

/** The `Idempotency-Key` header: a new random id per action (e.g. crypto.randomUUID()). */
export const idempotencyKeySchema = z
  .string()
  .trim()
  .regex(/^[\w-]{8,64}$/, 'use 8–64 letters, numbers, - or _')
  .optional();

export function parseIdempotencyKey(raw: string | undefined): string | undefined {
  const parsed = idempotencyKeySchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Idempotency-Key: use 8–64 letters, numbers, - or _',
      HttpStatus.BAD_REQUEST,
    );
  }
  return parsed.data;
}

/**
 * Makes "create" actions safe to repeat (double click, network retry): the first call runs, a
 * repeat with the same key gets the same result id, a repeat while the first still runs gets 409.
 * Keys are scoped per user and action, and kept 24 hours.
 */
@Injectable()
export class IdempotencyService {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async run(
    scope: string,
    key: string | undefined,
    create: () => Promise<string>,
  ): Promise<string> {
    if (!key) return create();

    const redisKey = `idem:${scope}:${key}`;
    const claimed = await this.redis.set(redisKey, IN_PROGRESS, 'EX', TTL_SECONDS, 'NX');
    if (claimed !== 'OK') {
      const existing = await this.redis.get(redisKey);
      if (existing && existing !== IN_PROGRESS) return existing;
      throw new AppError(
        'REQUEST_IN_PROGRESS',
        'This is already being saved. Please wait a moment.',
        HttpStatus.CONFLICT,
      );
    }
    try {
      const id = await create();
      await this.redis.set(redisKey, id, 'EX', TTL_SECONDS);
      return id;
    } catch (error) {
      await this.redis.del(redisKey); // a failed attempt may be retried with the same key
      throw error;
    }
  }
}
