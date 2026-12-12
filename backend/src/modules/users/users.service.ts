import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error.js';
import { Paginated } from '../../common/http/paginated.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { Role, UserStatus } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { RefreshTokenService } from '../auth/refresh-token.service.js';
import type { ListUsersQuery, UpdateUser } from './users.schemas.js';

const USER_LIST_SELECT = {
  id: true,
  email: true,
  name: true,
  avatarUrl: true,
  role: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  accounts: { select: { provider: true, username: true } },
} as const satisfies Prisma.UserSelect;

type UserRow = Prisma.UserGetPayload<{ select: typeof USER_LIST_SELECT }>;

export interface UserResponse {
  id: string;
  email: string | null;
  name: string;
  avatarUrl: string | null;
  role: Role;
  status: UserStatus;
  lastLoginAt: string | null;
  createdAt: string;
  /** How this user signs in, e.g. ["GOOGLE", "TELEGRAM"]. */
  loginMethods: string[];
  telegramUsername: string | null;
}

function toUserResponse(row: UserRow): UserResponse {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatarUrl: row.avatarUrl,
    role: row.role,
    status: row.status,
    lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    loginMethods: row.accounts.map((account) => account.provider),
    telegramUsername: row.accounts.find((a) => a.provider === 'TELEGRAM')?.username ?? null,
  };
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly refreshTokens: RefreshTokenService,
  ) {}

  async list(query: ListUsersQuery): Promise<Paginated<UserResponse>> {
    const where: Prisma.UserWhereInput = {
      role: query.role,
      status: query.status,
      ...(query.search && {
        OR: [
          { name: { contains: query.search, mode: 'insensitive' } },
          { email: { contains: query.search, mode: 'insensitive' } },
          {
            accounts: {
              some: { username: { contains: query.search.replace(/^@/, '').toLowerCase() } },
            },
          },
        ],
      }),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: USER_LIST_SELECT,
        orderBy: [{ role: 'asc' }, { createdAt: 'desc' }],
        ...Paginated.window(query),
      }),
      this.prisma.user.count({ where }),
    ]);
    return new Paginated(rows.map(toUserResponse), total, query);
  }

  async get(id: string): Promise<UserResponse> {
    const row = await this.prisma.user.findUnique({ where: { id }, select: USER_LIST_SELECT });
    if (!row) throw new AppError('USER_NOT_FOUND', 'User not found.', HttpStatus.NOT_FOUND);
    return toUserResponse(row);
  }

  /**
   * Admin changes a user's role, status or name.
   * Guards: you cannot lower your own role or disable yourself, and the shop always keeps
   * at least one active admin.
   */
  async update(actorId: string, id: string, changes: UpdateUser, ip?: string) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findUnique({ where: { id }, select: USER_LIST_SELECT });
      if (!before) throw new AppError('USER_NOT_FOUND', 'User not found.', HttpStatus.NOT_FOUND);

      const losesAdmin =
        before.role === Role.ADMIN &&
        before.status === UserStatus.ACTIVE &&
        ((changes.role !== undefined && changes.role !== Role.ADMIN) ||
          changes.status === UserStatus.DISABLED);

      if (id === actorId && losesAdmin) {
        throw new AppError(
          'CANNOT_DEMOTE_SELF',
          'You cannot remove your own admin access. Ask another admin.',
          HttpStatus.CONFLICT,
        );
      }
      if (losesAdmin) {
        // Lock the admin rows so two admins cannot demote each other at the same moment.
        const admins = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' FOR UPDATE`;
        if (admins.length <= 1) {
          throw new AppError(
            'LAST_ADMIN',
            'The shop must keep at least one active admin.',
            HttpStatus.CONFLICT,
          );
        }
      }

      const after = await tx.user.update({
        where: { id },
        data: changes,
        select: USER_LIST_SELECT,
      });
      await this.audit.record(
        {
          userId: actorId,
          action: 'user.update',
          entity: 'user',
          entityId: id,
          before: { role: before.role, status: before.status, name: before.name },
          after: { role: after.role, status: after.status, name: after.name },
          ip,
        },
        tx,
      );
      return after;
    });

    if (changes.status === UserStatus.DISABLED) {
      await this.refreshTokens.revokeAllForUser(id); // signed out everywhere, at once
    }
    return toUserResponse(updated);
  }
}
