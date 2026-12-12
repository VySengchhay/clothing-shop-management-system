import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { DependencyHealthIndicators, HealthController } from './health.controller.js';

@Module({
  // On SIGTERM, /ready answers 503 for 3 s so the load balancer stops sending traffic first.
  imports: [TerminusModule.forRoot({ gracefulShutdownTimeoutMs: 3000 })],
  controllers: [HealthController],
  providers: [DependencyHealthIndicators],
})
export class HealthModule {}
