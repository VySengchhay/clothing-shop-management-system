import { Injectable, Logger } from '@nestjs/common';
import { currentRequest } from '../../common/http/request-context.js';
import { Paginated } from '../../common/http/paginated.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { AuditLogQuery } from './audit.schemas.js';

export interface AuditEntry {
  /** Who did it (null for the system). */
  userId: string | null;
  /** e.g. "user.role_change", "staff_invite.create", "product.update" */
  action: string;
  entity: string;
  entityId?: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  /** Defaults to the current request's client IP. */
  ip?: string;
}

const AUDIT_SELECT = {
  id: true,
  action: true,
  entity: true,
  entityId: true,
  before: true,
  after: true,
  ip: true,
  requestId: true,
  createdAt: true,
  user: { select: { id: true, name: true, role: true } },
} as const satisfies Prisma.AuditLogSelect;

type AuditRow = Prisma.AuditLogGetPayload<{ select: typeof AUDIT_SELECT }>;

const toAuditItem = (row: AuditRow) => ({
  id: row.id,
  action: row.action,
  entity: row.entity,
  entityId: row.entityId,
  /** null = done by the system (payment check, expiry job). */
  user: row.user,
  before: row.before,
  after: row.after,
  ip: row.ip,
  requestId: row.requestId,
  createdAt: row.createdAt.toISOString(),
});

/**
 * Records who changed what. Pass `tx` to write in the same transaction as the change.
 * IP and request id are taken from the current request, so an entry can be matched to its logs.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AuditEntry, tx?: Prisma.TransactionClient): Promise<void> {
    const request = currentRequest();
    await (tx ?? this.prisma).auditLog.create({
      data: { ...entry, ip: entry.ip ?? request?.ip, requestId: request?.requestId },
    });
    this.logger.log(
      { action: entry.action, entity: entry.entity, entityId: entry.entityId, by: entry.userId },
      'Audit',
    );
  }

  /** ADMIN: search the whole log, newest first. */
  async list(query: AuditLogQuery) {
    const and: Prisma.AuditLogWhereInput[] = [];
    if (query.entity) and.push({ entity: query.entity });
    if (query.entityId) and.push({ entityId: query.entityId });
    if (query.userId) and.push({ userId: query.userId });
    if (query.action) {
      and.push(
        query.action.endsWith('*')
          ? { action: { startsWith: query.action.slice(0, -1) } }
          : { action: query.action },
      );
    }
    if (query.from || query.to) and.push({ createdAt: { gte: query.from, lte: query.to } });
    const where: Prisma.AuditLogWhereInput = { AND: and };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        select: AUDIT_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...Paginated.window(query),
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return new Paginated(rows.map(toAuditItem), total, query);
  }

  /** Everything that happened to one record, oldest first (e.g. an order's timeline). */
  async history(entity: string, entityId: string) {
    const rows = await this.prisma.auditLog.findMany({
      where: { entity, entityId },
      select: AUDIT_SELECT,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 200,
    });
    return rows.map(toAuditItem);
  }
}
