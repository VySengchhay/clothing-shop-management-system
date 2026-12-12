import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service.js';

/** Global: almost every admin action writes an audit entry. */
@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
