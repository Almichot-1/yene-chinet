import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { config } from '../../config';
import { logger } from '../../infra/messaging.module';
import { DeliveryProcessor } from './delivery.processor';

export const QUEUE_NAME = 'notification.deliveries';

/**
 * BullMQ queue `notification.deliveries`: attempts = DELIVERY_ATTEMPTS (3) with
 * exponential backoff. When Redis is unavailable the delivery runs in-process
 * with the same retry policy, so a send request never blocks or gets lost.
 */
@Injectable()
export class DeliveryQueue implements OnApplicationBootstrap, OnModuleDestroy {
  private queue?: Queue;
  private worker?: Worker;
  private conn?: IORedis;
  private ready = false;

  constructor(private readonly processor: DeliveryProcessor) {}

  async onApplicationBootstrap(): Promise<void> {
    if (config.NODE_ENV === 'test') return;
    try {
      this.conn = new IORedis(config.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: true });
      this.conn.on('error', () => undefined);
      this.conn.on('ready', () => (this.ready = true));
      this.conn.on('end', () => (this.ready = false));
      await this.conn.connect();
      this.ready = true;
      this.queue = new Queue(QUEUE_NAME, { connection: this.conn });
      this.worker = new Worker(
        QUEUE_NAME,
        async (job) => {
          const final = job.attemptsMade + 1 >= (job.opts.attempts ?? config.DELIVERY_ATTEMPTS);
          return this.processor.process(job.data.deliveryId, { final });
        },
        { connection: this.conn, concurrency: 10 },
      );
      this.worker.on('error', (err) => logger.warn({ err: err?.message }, 'Delivery worker error'));
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'Redis unavailable — deliveries run in-process');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
    this.conn?.disconnect();
  }

  /** Never throws and never waits for the provider. */
  async enqueue(deliveryIds: string[]): Promise<void> {
    for (const deliveryId of deliveryIds) {
      if (this.queue && this.ready) {
        try {
          await this.queue.add('deliver', { deliveryId }, {
            jobId: deliveryId,
            attempts: config.DELIVERY_ATTEMPTS,
            backoff: { type: 'exponential', delay: config.DELIVERY_BACKOFF_MS },
            removeOnComplete: 1000,
            removeOnFail: 5000,
          });
          continue;
        } catch (err: any) {
          logger.warn({ err: err?.message }, 'Queue add failed — running in-process');
        }
      }
      void this.runInline(deliveryId);
    }
  }

  /** Same policy as the queue: N attempts, exponential backoff, final attempt dead-letters. */
  async runInline(deliveryId: string, sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<string> {
    const attempts = config.DELIVERY_ATTEMPTS;
    for (let i = 0; i < attempts; i += 1) {
      try {
        return await this.processor.process(deliveryId, { final: i === attempts - 1 });
      } catch {
        await sleep(config.DELIVERY_BACKOFF_MS * 2 ** i);
      }
    }
    return 'dead';
  }
}
