import { BullModule } from '@nestjs/bullmq';
import { type DynamicModule, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.schema.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { BakongLiveGateway } from './bakong/bakong-live.gateway.js';
import { BakongMockGateway } from './bakong/bakong-mock.gateway.js';
import { BAKONG_GATEWAY } from './bakong/bakong.types.js';
import { PAYMENTS_QUEUE, PaymentsJobScheduler, PaymentsProcessor } from './payments.jobs.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';

@Module({})
export class PaymentsModule {
  /**
   * @param jobs run the background jobs (Bakong checks, order expiry). Off in tests, which call
   *             the service directly; on in every API server otherwise (BullMQ runs each job once).
   */
  static register({ jobs }: { jobs: boolean }): DynamicModule {
    return {
      module: PaymentsModule,
      imports: [
        InventoryModule,
        ...(jobs
          ? [
              BullModule.forRootAsync({
                inject: [ConfigService],
                useFactory: (config: ConfigService<Env, true>) => ({
                  connection: { url: config.get('REDIS_URL', { infer: true }) },
                  prefix: 'bull',
                }),
              }),
              BullModule.registerQueue({ name: PAYMENTS_QUEUE }),
            ]
          : []),
      ],
      controllers: [PaymentsController],
      providers: [
        PaymentsService,
        BakongLiveGateway,
        BakongMockGateway,
        {
          provide: BAKONG_GATEWAY,
          inject: [ConfigService, BakongLiveGateway, BakongMockGateway],
          useFactory: (
            config: ConfigService<Env, true>,
            live: BakongLiveGateway,
            mock: BakongMockGateway,
          ) => (config.get('BAKONG_MODE', { infer: true }) === 'live' ? live : mock),
        },
        ...(jobs ? [PaymentsJobScheduler, PaymentsProcessor] : []),
      ],
      exports: [PaymentsService],
    };
  }
}
