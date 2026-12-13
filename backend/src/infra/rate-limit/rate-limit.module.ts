import { Global, Module } from '@nestjs/common';
import { RateLimitService } from './rate-limit.service.js';

/** The guard itself is registered in AuthModule, so it runs between the auth and roles guards. */
@Global()
@Module({
  providers: [RateLimitService],
  exports: [RateLimitService],
})
export class RateLimitModule {}
