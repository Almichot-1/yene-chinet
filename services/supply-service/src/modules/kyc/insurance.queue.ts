import { Inject, Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { config } from '../../config';
import { PrismaService } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import { ServiceClients } from '../../common/clients';
import { EligibilityService } from '../driver/eligibility.service';

export const QUEUE_NAME = 'supply.kyc';
export const INSURANCE_QUEUE = Symbol('INSURANCE_QUEUE');

/** Scheduling port so tests (and Redis outages) do not need BullMQ. */
export interface InsuranceScheduler {
  scheduleReminder(job: { vehicleId: string; driverId: string; expiresAt: string }): Promise<void>;
}

/**
 * Insurance expiry (design 5.5: "Approval of VEHICLE_INSURANCE creates an expiry reminder job (BullMQ)")
 * plus the old daily insurance-expiry check (old job matching.insurance-expiry-check).
 */
@Injectable()
export class InsuranceQueue implements InsuranceScheduler, OnApplicationBootstrap, OnModuleDestroy {
  private queue?: Queue;
  private worker?: Worker;

  constructor(
    private readonly prisma: PrismaService,
    private readonly eligibility: EligibilityService,
    private readonly clients: ServiceClients,
  ) {}

  private connection() {
    const url = new URL(config.REDIS_URL);
    return { host: url.hostname, port: Number(url.port || 6379), password: url.password || undefined, maxRetriesPerRequest: null as null };
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!config.QUEUE_ENABLED || config.NODE_ENV === 'test') return;
    try {
      this.queue = new Queue(QUEUE_NAME, { connection: this.connection() });
      this.queue.on('error', (err) => logger.warn({ err: err.message }, 'KYC queue error'));
      this.worker = new Worker(
        QUEUE_NAME,
        async (job) => {
          if (job.name === 'insurance-expiry-reminder') await this.remind(job.data);
          if (job.name === 'insurance-expiry-sweep') await this.expireInsurance(new Date());
        },
        { connection: this.connection() },
      );
      this.worker.on('error', (err) => logger.warn({ err: err.message }, 'KYC worker error'));
      await this.queue.add('insurance-expiry-sweep', {}, { repeat: { pattern: '0 3 * * *' }, jobId: 'insurance-expiry-sweep' });
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'BullMQ unavailable; insurance jobs disabled');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
  }

  async scheduleReminder(job: { vehicleId: string; driverId: string; expiresAt: string }): Promise<void> {
    if (!this.queue) return;
    const remindAt = new Date(job.expiresAt).getTime() - config.INSURANCE_REMINDER_DAYS * 86_400_000;
    await this.queue
      .add('insurance-expiry-reminder', job, {
        delay: Math.max(0, remindAt - Date.now()),
        jobId: `insurance-${job.vehicleId}-${new Date(job.expiresAt).getTime()}`,
        removeOnComplete: true,
      })
      .catch((err) => logger.warn({ err: err?.message }, 'Could not schedule insurance reminder'));
  }

  private async remind(data: { vehicleId: string; driverId: string; expiresAt: string }) {
    const vehicle = await this.prisma.vehicle.findUnique({ where: { id: data.vehicleId }, select: { plateNumber: true, insuranceExpiry: true } });
    if (!vehicle || !vehicle.insuranceExpiry || vehicle.insuranceExpiry.toISOString() !== new Date(data.expiresAt).toISOString()) return;
    await this.clients.notify('insurance_expiring', data.driverId, { plateNumber: vehicle.plateNumber, expiresAt: data.expiresAt });
  }

  /** Expires approved insurance documents past their date and recomputes eligibility. */
  async expireInsurance(now: Date): Promise<{ expired: number }> {
    const docs = await this.prisma.driverDocument.findMany({
      where: { type: 'VEHICLE_INSURANCE', status: 'APPROVED', expiresAt: { lt: now } },
      select: { id: true, driverId: true, vehicleId: true },
    });
    for (const d of docs) {
      await this.prisma.$transaction(async (tx) => {
        await tx.driverDocument.update({ where: { id: d.id }, data: { status: 'EXPIRED' } });
        if (d.vehicleId) await tx.vehicle.update({ where: { id: d.vehicleId }, data: { verificationStatus: 'PENDING' } });
        await this.eligibility.sync(d.driverId, tx);
      });
      await this.clients.notify('insurance_expired', d.driverId, { vehicleId: d.vehicleId });
    }
    return { expired: docs.length };
  }
}
