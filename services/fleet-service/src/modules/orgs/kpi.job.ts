import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { config } from '../../config';
import { logger } from '../../infra/messaging.module';
import { FleetService } from './fleet.service';

/** BullMQ repeatable job `fleet.kpi`: daily org_kpi_daily snapshot (design 5.6). Fail soft without Redis. */
@Injectable()
export class KpiJob implements OnApplicationBootstrap, OnModuleDestroy {
  private queue?: Queue;
  private worker?: Worker;
  private conn?: IORedis;

  constructor(private readonly fleet: FleetService) {}

  async onApplicationBootstrap(): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;
    try {
      this.conn = new IORedis(config.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: true });
      this.conn.on('error', () => undefined);
      await this.conn.connect();
      this.queue = new Queue('fleet.kpi', { connection: this.conn });
      await this.queue.add('snapshot', {}, { repeat: { pattern: config.KPI_CRON }, jobId: 'fleet-kpi-daily', removeOnComplete: 50, removeOnFail: 50 });
      this.worker = new Worker('fleet.kpi', async () => this.fleet.snapshotAll(), { connection: this.conn });
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'KPI job not scheduled (Redis unavailable)');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
    this.conn?.disconnect();
  }
}
