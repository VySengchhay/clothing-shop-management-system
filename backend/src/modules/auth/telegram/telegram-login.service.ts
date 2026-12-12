import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Env } from '../../../config/env.schema.js';
import { AuthProvider } from '../../../generated/prisma/enums.js';
import { REDIS } from '../../../infra/redis/redis.module.js';
import type { ExternalIdentity } from '../auth.service.js';

/** The fields the Telegram Login Widget sends (https://core.telegram.org/widgets/login). */
export const telegramAuthDataSchema = z.object({
  id: z.coerce.number().int().positive(),
  first_name: z.string().max(256),
  last_name: z.string().max(256).optional(),
  username: z.string().max(64).optional(),
  photo_url: z.url().max(1024).optional(),
  auth_date: z.coerce.number().int().positive(),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
});

export type TelegramAuthData = z.infer<typeof telegramAuthDataSchema>;

export class TelegramLoginError extends Error {
  constructor(
    readonly code:
      'TELEGRAM_NOT_CONFIGURED' | 'TELEGRAM_INVALID' | 'TELEGRAM_EXPIRED' | 'TELEGRAM_REPLAYED',
    message: string,
  ) {
    super(message);
  }
}

/**
 * Verifies Telegram Login Widget data:
 *   secret = SHA256(bot token)
 *   hash   = HMAC-SHA256(secret, "key=value" lines of every other field, sorted, joined by "\n")
 * Plus: auth_date must be recent, and each signed payload can be used only once.
 */
@Injectable()
export class TelegramLoginService {
  private readonly logger = new Logger(TelegramLoginService.name);
  private readonly secret: Buffer | null;
  private readonly maxAgeSeconds: number;
  readonly botUsername: string | undefined;

  constructor(
    config: ConfigService<Env, true>,
    @Inject(REDIS) private readonly redis: Redis,
  ) {
    const token = config.get('TELEGRAM_BOT_TOKEN', { infer: true });
    this.secret = token ? createHash('sha256').update(token).digest() : null;
    this.maxAgeSeconds = config.get('TELEGRAM_AUTH_MAX_AGE_SECONDS', { infer: true });
    this.botUsername = config.get('TELEGRAM_BOT_USERNAME', { infer: true });
    if (!token) {
      this.logger.warn('Telegram login is not configured (TELEGRAM_BOT_TOKEN)');
    }
  }

  get enabled(): boolean {
    return this.secret !== null;
  }

  /**
   * @param raw every field Telegram sent, as strings (query string or JSON body).
   *            The hash covers all of them, including fields this API does not use.
   */
  async verify(raw: Record<string, unknown>): Promise<ExternalIdentity> {
    if (!this.secret) {
      throw new TelegramLoginError('TELEGRAM_NOT_CONFIGURED', 'Telegram login is not configured');
    }

    const parsed = telegramAuthDataSchema.safeParse(raw);
    if (!parsed.success) {
      throw new TelegramLoginError('TELEGRAM_INVALID', 'Telegram login data is incomplete');
    }
    const data = parsed.data;

    const checkString = Object.keys(raw)
      .filter((key) => key !== 'hash' && raw[key] !== undefined && raw[key] !== null)
      .sort()
      .map((key) => `${key}=${String(raw[key])}`)
      .join('\n');
    const expected = createHmac('sha256', this.secret).update(checkString).digest();
    const received = Buffer.from(data.hash, 'hex');
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
      throw new TelegramLoginError('TELEGRAM_INVALID', 'Telegram signature does not match');
    }

    const ageSeconds = Math.floor(Date.now() / 1000) - data.auth_date;
    if (ageSeconds > this.maxAgeSeconds || ageSeconds < -60) {
      throw new TelegramLoginError('TELEGRAM_EXPIRED', 'Telegram login data is too old');
    }

    // One use per signed payload: a copied link or request cannot sign in again.
    const fresh = await this.redis.set(
      `auth:telegram:used:${data.hash}`,
      '1',
      'EX',
      this.maxAgeSeconds + 60,
      'NX',
    );
    if (fresh !== 'OK') {
      throw new TelegramLoginError('TELEGRAM_REPLAYED', 'Telegram login data was already used');
    }

    const name = [data.first_name, data.last_name].filter(Boolean).join(' ').trim();
    return {
      provider: AuthProvider.TELEGRAM,
      providerUserId: String(data.id),
      emailVerified: false, // Telegram never shares an email
      name: (name || data.username || 'Telegram user').slice(0, 100),
      avatarUrl: data.photo_url,
      username: data.username?.toLowerCase(),
    };
  }
}
