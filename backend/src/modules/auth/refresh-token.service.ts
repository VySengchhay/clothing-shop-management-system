import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AppError } from '../../common/errors/app-error.js';
import type { Env } from '../../config/env.schema.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

/** A rotated token presented again within this window is treated as a race between tabs, not theft. */
const REUSE_GRACE_MS = 20_000;

export interface ClientInfo {
  userAgent?: string;
  ip?: string;
}

export interface IssuedRefreshToken {
  token: string;
  expiresAt: Date;
}

export interface RotatedRefreshToken extends IssuedRefreshToken {
  userId: string;
}

const invalid = () =>
  new AppError('INVALID_REFRESH_TOKEN', 'Please sign in again.', HttpStatus.UNAUTHORIZED);

/**
 * Opaque refresh tokens: 256 random bits, stored only as a SHA-256 hash.
 * Every use rotates the token. Using an already-rotated token (stolen copy) revokes the
 * whole family, which signs that device out everywhere the family was used.
 */
@Injectable()
export class RefreshTokenService {
  private readonly logger = new Logger(RefreshTokenService.name);
  private readonly ttlMs: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    config: ConfigService<Env, true>,
  ) {
    this.ttlMs = config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true }) * 24 * 60 * 60 * 1000;
  }

  /** Starts a new family (a new sign-in on one device). */
  async issue(userId: string, client: ClientInfo): Promise<IssuedRefreshToken> {
    const token = this.generate();
    const expiresAt = new Date(Date.now() + this.ttlMs);
    await this.prisma.refreshToken.create({
      data: {
        userId,
        familyId: randomUUID(),
        tokenHash: this.hash(token),
        expiresAt,
        userAgent: client.userAgent?.slice(0, 500),
        ip: client.ip,
      },
    });
    return { token, expiresAt };
  }

  /** Spends the token and returns its replacement (same family, fresh expiry). */
  async rotate(token: string, client: ClientInfo): Promise<RotatedRefreshToken> {
    const current = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: this.hash(token) },
    });
    if (!current) {
      throw invalid();
    }

    if (current.revokedAt) {
      const rotatedRecently =
        current.replacedById && Date.now() - current.revokedAt.getTime() < REUSE_GRACE_MS;
      if (!rotatedRecently) {
        await this.revokeFamily(current.familyId);
        await this.audit.record({
          userId: current.userId,
          action: 'auth.token_reuse',
          entity: 'user',
          entityId: current.userId,
          after: { familyId: current.familyId, signedOut: 'this device' },
        });
        this.logger.warn(
          { userId: current.userId, familyId: current.familyId },
          'Refresh token reuse detected — family revoked',
        );
      }
      throw invalid();
    }

    if (current.expiresAt.getTime() <= Date.now()) {
      throw invalid();
    }

    const next = this.generate();
    const expiresAt = new Date(Date.now() + this.ttlMs);

    await this.prisma.$transaction(async (tx) => {
      const replacement = await tx.refreshToken.create({
        data: {
          userId: current.userId,
          familyId: current.familyId,
          tokenHash: this.hash(next),
          expiresAt,
          userAgent: client.userAgent?.slice(0, 500),
          ip: client.ip,
        },
      });
      // Conditional: if two requests race with the same token, only one wins.
      const spent = await tx.refreshToken.updateMany({
        where: { id: current.id, revokedAt: null },
        data: { revokedAt: new Date(), replacedById: replacement.id },
      });
      if (spent.count !== 1) {
        throw invalid(); // rolls back the replacement
      }
    });

    return { token: next, expiresAt, userId: current.userId };
  }

  /** Sign out this device: revokes the token's whole family. Unknown tokens are ignored. */
  async revoke(token: string): Promise<void> {
    const current = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: this.hash(token) },
      select: { familyId: true },
    });
    if (current) {
      await this.revokeFamily(current.familyId);
    }
  }

  /** Sign out everywhere. */
  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private generate(): string {
    return randomBytes(32).toString('base64url');
  }

  private hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
