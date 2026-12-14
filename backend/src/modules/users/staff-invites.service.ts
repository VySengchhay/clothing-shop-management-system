import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuthProvider, Role } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { CreateInvite } from './users.schemas.js';

const INVITE_DAYS = 7;

const INVITE_SELECT = {
  id: true,
  email: true,
  telegramUsername: true,
  role: true,
  expiresAt: true,
  acceptedAt: true,
  createdAt: true,
  invitedBy: { select: { id: true, name: true } },
} as const satisfies Prisma.StaffInviteSelect;

type InviteRow = Prisma.StaffInviteGetPayload<{ select: typeof INVITE_SELECT }>;

export interface InviteResponse {
  id: string;
  email: string | null;
  telegramUsername: string | null;
  role: Role;
  status: 'PENDING' | 'ACCEPTED' | 'EXPIRED';
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
  invitedBy: { id: string; name: string };
}

function toInviteResponse(row: InviteRow): InviteResponse {
  const status = row.acceptedAt ? 'ACCEPTED' : row.expiresAt < new Date() ? 'EXPIRED' : 'PENDING';
  return {
    id: row.id,
    email: row.email,
    telegramUsername: row.telegramUsername,
    role: row.role,
    status,
    expiresAt: row.expiresAt.toISOString(),
    acceptedAt: row.acceptedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    invitedBy: row.invitedBy,
  };
}

const RANK: Record<Role, number> = { CUSTOMER: 0, STAFF: 1, ADMIN: 2 };

/**
 * Staff join by invite. If the person already has an account (they shopped online, or signed in
 * once), the role is given right away. Otherwise it is given on their first login with that
 * Google email or Telegram username (see AuthService.signInWithIdentity).
 */
@Injectable()
export class StaffInvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<InviteResponse[]> {
    const rows = await this.prisma.staffInvite.findMany({
      select: INVITE_SELECT,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map(toInviteResponse);
  }

  async create(actorId: string, input: CreateInvite, ip?: string): Promise<InviteResponse> {
    return this.prisma.$transaction(async (tx) => {
      const existingUser = input.email
        ? await tx.user.findUnique({
            where: { email: input.email },
            select: { id: true, role: true },
          })
        : await tx.authAccount
            .findFirst({
              where: { provider: AuthProvider.TELEGRAM, username: input.telegramUsername },
              select: { user: { select: { id: true, role: true } } },
            })
            .then((account) => account?.user ?? null);

      if (existingUser && RANK[existingUser.role] >= RANK[input.role]) {
        throw new AppError(
          'ALREADY_HAS_ROLE',
          `This person is already ${existingUser.role.toLowerCase()}.`,
          HttpStatus.CONFLICT,
        );
      }

      // Replace an older pending invite for the same person.
      await tx.staffInvite.deleteMany({
        where: {
          acceptedAt: null,
          ...(input.email ? { email: input.email } : { telegramUsername: input.telegramUsername }),
        },
      });

      const invite = await tx.staffInvite.create({
        data: {
          email: input.email,
          telegramUsername: input.telegramUsername,
          role: input.role,
          invitedById: actorId,
          expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000),
          ...(existingUser && { acceptedAt: new Date(), acceptedById: existingUser.id }),
        },
        select: INVITE_SELECT,
      });

      if (existingUser) {
        await tx.user.update({ where: { id: existingUser.id }, data: { role: input.role } });
      }

      await this.audit.record(
        {
          userId: actorId,
          action: existingUser ? 'staff_invite.create_and_apply' : 'staff_invite.create',
          entity: 'staff_invite',
          entityId: invite.id,
          after: {
            email: input.email ?? null,
            telegramUsername: input.telegramUsername ?? null,
            role: input.role,
            appliedToUserId: existingUser?.id ?? null,
          },
          ip,
        },
        tx,
      );
      return toInviteResponse(invite);
    });
  }

  async revoke(actorId: string, id: string, ip?: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const invite = await tx.staffInvite.findFirst({
        where: { id, acceptedAt: null },
        select: { email: true, telegramUsername: true, role: true },
      });
      if (!invite) {
        throw new AppError(
          'INVITE_NOT_PENDING',
          'Invite not found or already accepted.',
          HttpStatus.NOT_FOUND,
        );
      }
      await tx.staffInvite.delete({ where: { id } });
      // Who the invite was for, so the activity log still says it after the row is gone.
      await this.audit.record(
        {
          userId: actorId,
          action: 'staff_invite.revoke',
          entity: 'staff_invite',
          entityId: id,
          before: invite,
          ip,
        },
        tx,
      );
    });
  }
}
