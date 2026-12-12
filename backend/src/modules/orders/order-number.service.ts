import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Env } from '../../config/env.schema.js';

/**
 * Human-friendly order numbers: ORD-20261213-0001, ORD-20261213-0002, …
 * The day is the shop's local day (Asia/Phnom_Penh), so a sale at 1 a.m. belongs to "today"
 * for the staff, not to yesterday in UTC. The counter is one atomic upsert: no duplicates even
 * with several cashiers and several servers.
 */
@Injectable()
export class OrderNumberService {
  private readonly dayFormat: Intl.DateTimeFormat;

  constructor(config: ConfigService<Env, true>) {
    this.dayFormat = new Intl.DateTimeFormat('en-CA', {
      timeZone: config.get('SHOP_TIMEZONE', { infer: true }),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  }

  /** "20261213" for the shop's current day. */
  localDay(at = new Date()): string {
    return this.dayFormat.format(at).replaceAll('-', '');
  }

  async next(tx: Prisma.TransactionClient, at = new Date()): Promise<string> {
    const day = this.localDay(at);
    const [row] = await tx.$queryRaw<{ value: number }[]>`
      INSERT INTO order_number_counters (day, value) VALUES (${day}, 1)
      ON CONFLICT (day) DO UPDATE SET value = order_number_counters.value + 1
      RETURNING value`;
    return `ORD-${day}-${String(row!.value).padStart(4, '0')}`;
  }
}
