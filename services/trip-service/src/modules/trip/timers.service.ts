import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker, JobsOptions } from 'bullmq';
import { config } from '../../config';
import { logger } from '../../infra/messaging.module';

export type TimerJob =
  | { name: 'auto-confirm'; data: { tripId: string; stage: 'PICKUP' | 'DELIVERY' } }
  | { name: 'persist-locations'; data: { tripId: string; points: any[] } }
  | { name: 'cleanup-locations'; data: Record<string, never> };

type Handler = (data: any) => Promise<void>;

/**
 * BullMQ timers for the trip service (design 1.3 "Background jobs"):
 * - auto-confirm: pickup/delivery handover auto-confirm after 10 minutes
 * - persist-locations: location batches are written to the DB from a queue (design 5.9)
 * - cleanup-locations: daily removal of raw points older than 90 days
 * Without Redis (QUEUES_ENABLED=false) delayed jobs fall back to in-process timers.
 */
@Injectable()
export class TimersService implements OnApplicationBootstrap, OnModuleDestroy {
  private queue?: Queue;
  private worker?: Worker;
  private readonly handlers = new Map<string, Handler>();
  private readonly localTimers = new Set<NodeJS.Timeout>();
  static readonly QUEUE = 'trip.timers';

  register(name: TimerJob['name'], handler: Handler): void {
    this.handlers.set(name, handler);
  }

  onApplicationBootstrap(): void {
    if (!config.QUEUES_ENABLED || config.NODE_ENV === 'test') return;
    const connection = { url: config.REDIS_URL, maxRetriesPerRequest: null } as any;
    this.queue = new Queue(TimersService.QUEUE, { connection });
    this.worker = new Worker(
      TimersService.QUEUE,
      async (job) => {
        const handler = this.handlers.get(job.name);
        if (handler) await handler(job.data);
      },
      { connection, concurrency: 5 },
    );
    this.worker.on('failed', (job, err) => logger.warn({ job: job?.name, err: err?.message }, 'Trip timer job failed'));
    this.queue.on('error', (err) => logger.warn({ err: err?.message }, 'Trip queue error'));
    this.worker.on('error', (err) => logger.warn({ err: err?.message }, 'Trip worker error'));
    void this.queue
      .add('cleanup-locations', {}, { repeat: { pattern: '30 2 * * *' }, jobId: 'cleanup-locations', removeOnComplete: true })
      .catch((err) => logger.warn({ err: err?.message }, 'Could not schedule location cleanup'));
  }

  async onModuleDestroy(): Promise<void> {
    for (const t of this.localTimers) clearTimeout(t);
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
  }

  async add(job: TimerJob, opts: JobsOptions = {}): Promise<void> {
    if (this.queue) {
      try {
        await this.queue.add(job.name, job.data, { removeOnComplete: true, removeOnFail: 100, attempts: 3, backoff: { type: 'exponential', delay: 1000 }, ...opts });
        return;
      } catch (err: any) {
        logger.warn({ err: err?.message, job: job.name }, 'Queue unavailable, running timer in-process');
      }
    }
    const handler = this.handlers.get(job.name);
    if (!handler) return;
    const run = () => handler(job.data).catch((err) => logger.warn({ err: err?.message, job: job.name }, 'In-process timer failed'));
    if (opts.delay && opts.delay > 0) {
      const t = setTimeout(() => {
        this.localTimers.delete(t);
        void run();
      }, opts.delay);
      t.unref?.();
      this.localTimers.add(t);
    } else {
      await run();
    }
  }
}
