import { Job, Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { createLogger } from '@yc/observability';
import { config } from '../../config';
import type { SchedulerPort } from '../../infra/ports';
import type { MatchingRepository } from './repository';
import type { MatchingEngine } from './engine';
import type { SurgeService } from './surge.service';

const log = createLogger({ service: 'matching-service', module: 'jobs' });

/** BullMQ queue names (CONVENTIONS §8: `<service>.<purpose>`). */
export const QUEUES = {
  OFFERS: 'matching.offers',
  MAINTENANCE: 'matching.maintenance',
  DLQ: 'matching.dlq',
} as const;

const connection = () => new IORedis(config.REDIS_URL, { maxRetriesPerRequest: null, enableReadyCheck: false });

/** Delayed jobs for batch timeouts and next batches (old jobs offers.expire / matching.attempt / matching.wait-response). */
export class BullScheduler implements SchedulerPort {
  readonly queue = new Queue(QUEUES.OFFERS, {
    connection: connection(),
    defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: 1000, removeOnFail: 5000 },
  });

  constructor() {
    this.queue.on('error', (err) => log.warn({ err: err?.message }, 'Offers queue error'));
  }

  async scheduleBatchTimeout(runId: string, batch: number, delayMs: number): Promise<void> {
    await this.queue.add('expire-due', { runId, batch }, { delay: delayMs, jobId: `expire-${runId}-${batch}-${Date.now()}` });
  }

  async scheduleNextBatch(runId: string, delayMs: number): Promise<void> {
    await this.queue.add('next-batch', { runId }, { delay: delayMs });
  }

  async close(): Promise<void> {
    await this.queue.close();
  }
}

/**
 * Workers + repeatable maintenance jobs:
 *  - sweep-expired (every 15 s): safety net for lost timers (old offers.candidate.cleanup)
 *  - surge-detect (old matching.surge.detect)
 *  - clear-cancelled-recent (hourly, old matching.cancelled.recent.clear)
 * A job that fails 3 times is copied to the `matching.dlq` queue (old matching.attempt.dlq).
 */
export class MatchingJobs {
  private workers: Worker[] = [];
  private maintenance?: Queue;
  private dlq?: Queue;

  constructor(
    private readonly engine: MatchingEngine,
    private readonly repo: MatchingRepository,
    private readonly surge: SurgeService,
  ) {}

  async start(): Promise<void> {
    this.dlq = new Queue(QUEUES.DLQ, { connection: connection() });
    this.maintenance = new Queue(QUEUES.MAINTENANCE, { connection: connection(), defaultJobOptions: { removeOnComplete: 100, removeOnFail: 500 } });
    for (const q of [this.dlq, this.maintenance]) q.on('error', (err) => log.warn({ err: err?.message }, 'Queue error'));
    await this.maintenance.add('sweep-expired', {}, { repeat: { every: 15_000 }, jobId: 'sweep-expired' });
    await this.maintenance.add('surge-detect', {}, { repeat: { every: config.MATCHING_SURGE_INTERVAL_SECONDS * 1000 }, jobId: 'surge-detect' });
    await this.maintenance.add('clear-cancelled-recent', {}, { repeat: { every: 3_600_000 }, jobId: 'clear-cancelled-recent' });

    const offers = new Worker(
      QUEUES.OFFERS,
      async (job: Job) => {
        if (job.name === 'expire-due') return this.engine.expireDue(job.data.runId);
        if (job.name === 'next-batch') return this.engine.runBatch(job.data.runId);
        return undefined;
      },
      { connection: connection(), concurrency: 10 },
    );
    const maint = new Worker(
      QUEUES.MAINTENANCE,
      async (job: Job) => {
        if (job.name === 'sweep-expired') return this.engine.sweepOverdue();
        if (job.name === 'surge-detect') {
          const cfg = (await this.repo.getConfig()).config;
          return this.surge.detect(cfg.city);
        }
        if (job.name === 'clear-cancelled-recent') return this.repo.clearCancelledRecently(new Date(Date.now() - 86_400_000));
        return undefined;
      },
      { connection: connection(), concurrency: 1 },
    );
    for (const w of [offers, maint]) {
      w.on('failed', (job, err) => {
        log.warn({ job: job?.name, attempts: job?.attemptsMade, err: err?.message }, 'Matching job failed');
        if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
          void this.dlq?.add(`${job.queueName}:${job.name}`, { data: job.data, error: err?.message, failedAt: new Date().toISOString() });
        }
      });
      w.on('error', (err) => log.warn({ err: err?.message }, 'Worker error'));
    }
    this.workers = [offers, maint];
  }

  async stop(): Promise<void> {
    await Promise.allSettled(this.workers.map((w) => w.close()));
    await Promise.allSettled([this.maintenance?.close(), this.dlq?.close()]);
  }
}
