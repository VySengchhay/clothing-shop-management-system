import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

export interface AuditEntry {
  /** Who did it (null for the system). */
  userId: string | null;
  /** e.g. "user.role_change", "staff_invite.create", "product.update" */
  action: string;
  entity: string;
  entityId?: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  ip?: string;
}

/** Records who changed what. Pass `tx` to write in the same transaction as the change. */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AuditEntry, tx?: Prisma.TransactionClient): Promise<void> {
    await (tx ?? this.prisma).auditLog.create({ data: entry });
    this.logger.log(
      { action: entry.action, entity: entry.entity, entityId: entry.entityId, by: entry.userId },
      'Audit',
    );
  }
}
