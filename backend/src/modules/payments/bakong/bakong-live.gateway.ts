import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { Env } from '../../../config/env.schema.js';
import { REDIS } from '../../../infra/redis/redis.module.js';
import type { BakongCheckResult, BakongGateway, BakongTransaction } from './bakong.types.js';

const TOKEN_KEY = 'bakong:api-token';
const TIMEOUT_MS = 10_000;

interface BakongResponse<T> {
  responseCode: number;
  responseMessage?: string;
  errorCode?: number | null;
  data?: T | null;
}

/**
 * The real Bakong Open API (https://api-bakong.nbc.gov.kh/document).
 * - POST /v1/check_transaction_by_md5 { md5 }  (Bearer token)
 * - POST /v1/renew_token { email }             (when the token has expired)
 * A renewed token is kept in Redis, so every server uses it and it survives restarts.
 */
@Injectable()
export class BakongLiveGateway implements BakongGateway {
  readonly mode = 'live' as const;
  private readonly logger = new Logger(BakongLiveGateway.name);
  private readonly baseUrl: string;
  private readonly envToken: string | undefined;
  private readonly email: string | undefined;

  constructor(
    config: ConfigService<Env, true>,
    @Inject(REDIS) private readonly redis: Redis,
  ) {
    this.baseUrl = config.get('BAKONG_API_URL', { infer: true }).replace(/\/+$/, '');
    this.envToken = config.get('BAKONG_API_TOKEN', { infer: true });
    this.email = config.get('BAKONG_API_EMAIL', { infer: true });
  }

  async checkByMd5(md5: string): Promise<BakongCheckResult> {
    let token = await this.currentToken();
    if (!token) return { status: 'UNKNOWN', reason: 'no Bakong API token' };

    let response = await this.post<BakongTransaction>(
      '/v1/check_transaction_by_md5',
      { md5 },
      token,
    );
    if (response.kind === 'unauthorized') {
      token = await this.renewToken();
      if (!token)
        return { status: 'UNKNOWN', reason: 'Bakong token expired and could not be renewed' };
      response = await this.post<BakongTransaction>('/v1/check_transaction_by_md5', { md5 }, token);
    }
    if (response.kind === 'unauthorized') {
      return { status: 'UNKNOWN', reason: 'Bakong rejected the renewed token' };
    }
    if (response.kind === 'error') return { status: 'UNKNOWN', reason: response.reason };

    const body = response.body;
    if (body.responseCode === 0 && body.data) {
      return { status: 'PAID', transaction: body.data };
    }
    // responseCode 1: "Transaction could not be found" (not paid yet) or failed.
    return { status: 'NOT_PAID' };
  }

  private async currentToken(): Promise<string | undefined> {
    return (await this.redis.get(TOKEN_KEY).catch(() => null)) ?? this.envToken;
  }

  /** Asks Bakong for a new token for the registered email (shared by all servers). */
  private async renewToken(): Promise<string | undefined> {
    if (!this.email) {
      this.logger.error('Bakong token rejected and BAKONG_API_EMAIL is not set — cannot renew');
      return undefined;
    }
    const response = await this.post<{ token?: string }>('/v1/renew_token', { email: this.email });
    const token = response.kind === 'ok' ? response.body.data?.token : undefined;
    if (!token) {
      const why =
        response.kind === 'ok'
          ? response.body.responseMessage
          : response.kind === 'error'
            ? response.reason
            : 'unauthorized';
      this.logger.error(`Bakong token renewal failed: ${why}`);
      return undefined;
    }
    await this.redis.set(TOKEN_KEY, token).catch(() => undefined);
    this.logger.log('Bakong API token renewed');
    return token;
  }

  private async post<T>(
    path: string,
    body: unknown,
    token?: string,
  ): Promise<
    | { kind: 'ok'; body: BakongResponse<T> }
    | { kind: 'unauthorized' }
    | { kind: 'error'; reason: string }
  > {
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token && { Authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status === 401 || res.status === 403) return { kind: 'unauthorized' };
      if (!res.ok) return { kind: 'error', reason: `Bakong HTTP ${res.status}` };
      return { kind: 'ok', body: (await res.json()) as BakongResponse<T> };
    } catch (error) {
      return { kind: 'error', reason: `Bakong unreachable: ${(error as Error).message}` };
    }
  }
}
