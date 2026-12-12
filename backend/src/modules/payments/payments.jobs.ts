import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { PaymentsService } from './payments.service.js';

export const PAYMENTS_QUEUE = 'payments';

const JOBS = {
  /** Ask Bakong about open QRs. Bakong has no webhook, so we poll. */
  CHECK_BAKONG: { name: 'check-bakong', everyMs: 5_000 },
  /** Mark unpaid orders past their time as EXPIRED. */
  EXPIRE_ORDERS: { name: 'expire-orders', everyMs: 30_000 },
} as const;

/**
 * Registers the repeating jobs. BullMQ keeps ONE schedule in Redis, so with several API servers
 * behind the load balancer each run happens once, on whichever server picks it up.
 */
@Injectable()
export class PaymentsJobScheduler implements OnApplicationBootstrap {
  constructor(@InjectQueue(PAYMENTS_QUEUE) private readonly queue: Queue) {}

  async onApplicationBootstrap(): Promise<void> {
    for (const job of Object.values(JOBS)) {
      await this.queue.upsertJobScheduler(
        job.name,
        { every: job.everyMs },
        {
          name: job.name,
          // Keep Redis small: only a few finished jobs are kept for debugging.
          opts: { removeOnComplete: 20, removeOnFail: 100 },
        },
      );
    }
  }
}

@Processor(PAYMENTS_QUEUE, { concurrency: 1 })
export class PaymentsProcessor extends WorkerHost {
  private readonly logger = new Logger(PaymentsProcessor.name);

  constructor(private readonly payments: PaymentsService) {
    super();
  }

  async process(job: Job): Promise<number> {
    switch (job.name) {
      case JOBS.CHECK_BAKONG.name:
        return this.payments.checkOpenPayments();
      case JOBS.EXPIRE_ORDERS.name:
        return this.payments.expireOrders();
      default:
        this.logger.warn(`Unknown job ${job.name}`);
        return 0;
    }
  }
}
