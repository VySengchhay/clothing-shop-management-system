import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

/** Infrastructure, used by almost every feature module, so it is global. */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
