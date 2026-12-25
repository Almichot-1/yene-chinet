import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { config } from '../../config';
import { logger } from '../../infra/messaging.module';
import { DashboardService } from './dashboard.service';

/** BullMQ repeatable job that refreshes the dashboard snapshot (design 1.3: BullMQ for background jobs). */
@Injectable()
export class SnapshotScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private queue?: Queue;
  private worker?: Worker;
  private connection?: IORedis;

  constructor(private readonly dashboard: DashboardService) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!config.JOBS_ENABLED || config.NODE_ENV === 'test') return;
    try {
      this.connection = new IORedis(config.REDIS_URL, { maxRetriesPerRequest: null });
      this.connection.on('error', (err) => logger.warn({ err: err.message }, 'Redis error (snapshots)'));
      this.queue = new Queue('admin.snapshots', { connection: this.connection });
      await this.queue.add('refresh', {}, { repeat: { every: config.SNAPSHOT_REFRESH_SECONDS * 1000 }, removeOnComplete: 10, removeOnFail: 20, jobId: 'dashboard-refresh' });
      this.worker = new Worker('admin.snapshots', async () => { await this.dashboard.refresh(); }, { connection: this.connection });
      this.worker.on('failed', (_job, err) => logger.warn({ err: err?.message }, 'Snapshot refresh failed'));
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'Snapshot scheduler not started');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
    await this.connection?.quit().catch(() => undefined);
  }
}
