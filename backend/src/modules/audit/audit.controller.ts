import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/auth/auth.decorators.js';
import { Role } from '../../generated/prisma/enums.js';
import { auditLogQuerySchema, type AuditLogQuery } from './audit.schemas.js';
import { AuditService } from './audit.service.js';

@ApiTags('admin: audit')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @ApiOperation({
    summary:
      'ADMIN: who changed what — filter by entity, entityId, user, action ("order.*"), dates',
  })
  list(@Query({ schema: auditLogQuerySchema }) query: AuditLogQuery) {
    return this.audit.list(query);
  }
}
