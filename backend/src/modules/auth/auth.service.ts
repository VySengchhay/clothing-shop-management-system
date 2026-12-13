import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { AppError } from '../../common/errors/app-error.js';
import { AuthProvider, Role, UserStatus } from '../../generated/prisma/enums.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessTokenService } from './access-token.service.js';
import { RefreshTokenService, type ClientInfo } from './refresh-token.service.js';

/** What a login provider (Google, Telegram) tells us about the person. */
export interface ExternalIdentity {
  provider: AuthProvider;
  providerUserId: string;
  /** Only trusted for account linking when emailVerified is true. */
  email?: string;
  emailVerified: boolean;
  name: string;
  avatarUrl?: string;
  /** Telegram @username, lower-cased, without @. */
  username?: string;
}

export interface Session {
  accessToken: string;
  expiresIn: number;
  user: AuthUser;
}

const USER_SELECT = {
  id: true,
  email: true,
  name: true,
  avatarUrl: true,
  role: true,
  status: true,
} as const satisfies Prisma.UserSelect;

export function toAuthUser(user: Pick<AuthUser, keyof AuthUser>): AuthUser {
  const { id, email, name, avatarUrl, role } = user;
  return { id, email, name, avatarUrl, role };
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly accessTokens: AccessTokenService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Finds or creates the user for an external login:
   * 1. the identity was seen before → that user
   * 2. a user with the same *verified* email exists (seeded admin, earlier login) → link it
   * 3. otherwise → new CUSTOMER
   * A pending staff invite for the email / Telegram username upgrades the role.
   */
  async signInWithIdentity(identity: ExternalIdentity, client: ClientInfo) {
    const email = identity.emailVerified ? identity.email?.trim().toLowerCase() : undefined;

    const userId = await this.prisma.$transaction(async (tx) => {
      const account = await tx.authAccount.findUnique({
        where: {
          provider_providerUserId: {
            provider: identity.provider,
            providerUserId: identity.providerUserId,
          },
        },
        select: { id: true, userId: true },
      });

      let user = account
        ? await tx.user.findUniqueOrThrow({ where: { id: account.userId }, select: USER_SELECT })
        : email
          ? await tx.user.findUnique({ where: { email }, select: USER_SELECT })
          : null;

      const isNewUser = !user;
      if (!user) {
        user = await tx.user.create({
          data: { email, name: identity.name, avatarUrl: identity.avatarUrl, role: Role.CUSTOMER },
          select: USER_SELECT,
        });
      }

      if (user.status === UserStatus.DISABLED) {
        throw new AppError(
          'ACCOUNT_DISABLED',
          'This account has been disabled. Please contact the shop.',
          HttpStatus.FORBIDDEN,
        );
      }

      if (account) {
        await tx.authAccount.update({
          where: { id: account.id },
          data: { email: identity.email, username: identity.username },
        });
      } else {
        await tx.authAccount.create({
          data: {
            userId: user.id,
            provider: identity.provider,
            providerUserId: identity.providerUserId,
            email: identity.email,
            username: identity.username,
          },
        });
      }

      const role = await this.acceptPendingInvite(tx, user.id, user.role, email, identity.username);

      await tx.user.update({
        where: { id: user.id },
        data: {
          lastLoginAt: new Date(),
          role,
          // Fill in what the account did not have yet (seeded admin has no avatar or a placeholder name).
          avatarUrl: user.avatarUrl ?? identity.avatarUrl,
          email: user.email ?? email,
        },
      });
      await this.audit.record(
        {
          userId: user.id,
          action: 'auth.login',
          entity: 'user',
          entityId: user.id,
          after: { provider: identity.provider, newUser: isNewUser, role },
        },
        tx,
      );
      return user.id;
    });

    const refresh = await this.refreshTokens.issue(userId, client);
    this.logger.log({ userId, provider: identity.provider }, 'User signed in');
    return { refresh };
  }

  /** Exchanges a refresh token for a new access token (and a rotated refresh token). */
  async refresh(refreshToken: string, client: ClientInfo) {
    const rotated = await this.refreshTokens.rotate(refreshToken, client);
    const user = await this.prisma.user.findUnique({
      where: { id: rotated.userId },
      select: USER_SELECT,
    });
    if (!user || user.status === UserStatus.DISABLED) {
      await this.refreshTokens.revokeAllForUser(rotated.userId);
      throw new AppError(
        'ACCOUNT_DISABLED',
        'This account has been disabled.',
        HttpStatus.FORBIDDEN,
      );
    }

    const session: Session = {
      accessToken: await this.accessTokens.sign(user.id),
      expiresIn: this.accessTokens.ttlSeconds,
      user: toAuthUser(user),
    };
    return { session, refresh: rotated };
  }

  /** Adds a second login method (e.g. Telegram) to an existing, signed-in user. */
  async linkIdentity(userId: string, identity: ExternalIdentity): Promise<void> {
    const existing = await this.prisma.authAccount.findUnique({
      where: {
        provider_providerUserId: {
          provider: identity.provider,
          providerUserId: identity.providerUserId,
        },
      },
      select: { userId: true },
    });
    if (existing?.userId === userId) return; // already linked
    if (existing) {
      throw new AppError(
        'IDENTITY_IN_USE',
        'This account is already linked to another user.',
        HttpStatus.CONFLICT,
      );
    }
    const sameProvider = await this.prisma.authAccount.findFirst({
      where: { userId, provider: identity.provider },
      select: { id: true },
    });
    if (sameProvider) {
      throw new AppError(
        'PROVIDER_ALREADY_LINKED',
        `A ${identity.provider.toLowerCase()} account is already linked.`,
        HttpStatus.CONFLICT,
      );
    }
    await this.prisma.authAccount.create({
      data: {
        userId,
        provider: identity.provider,
        providerUserId: identity.providerUserId,
        email: identity.email,
        username: identity.username,
      },
    });
  }

  logout(refreshToken: string | undefined): Promise<void> {
    return refreshToken ? this.refreshTokens.revoke(refreshToken) : Promise.resolve();
  }

  logoutEverywhere(userId: string): Promise<void> {
    return this.refreshTokens.revokeAllForUser(userId);
  }

  /** Loads the user for an access token; null when unknown or disabled. */
  async findActiveUser(userId: string): Promise<AuthUser | null> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: USER_SELECT });
    return user && user.status === UserStatus.ACTIVE ? toAuthUser(user) : null;
  }

  private async acceptPendingInvite(
    tx: Prisma.TransactionClient,
    userId: string,
    currentRole: Role,
    email: string | undefined,
    telegramUsername: string | undefined,
  ): Promise<Role> {
    const targets: Prisma.StaffInviteWhereInput[] = [];
    if (email) targets.push({ email });
    if (telegramUsername) targets.push({ telegramUsername });
    if (targets.length === 0) return currentRole;

    const invite = await tx.staffInvite.findFirst({
      where: { OR: targets, acceptedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (!invite) return currentRole;

    await tx.staffInvite.update({
      where: { id: invite.id },
      data: { acceptedAt: new Date(), acceptedById: userId },
    });
    // An invite never lowers a role (an admin invited as staff stays admin).
    const rank: Record<Role, number> = { CUSTOMER: 0, STAFF: 1, ADMIN: 2 };
    return rank[invite.role] > rank[currentRole] ? invite.role : currentRole;
  }
}
