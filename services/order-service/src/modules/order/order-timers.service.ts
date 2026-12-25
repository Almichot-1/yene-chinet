import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { OrderStatus } from '@yc/contracts';
import { config } from '../../config';
import { logger } from '../../infra/messaging.module';
import { PrismaService } from '../../infra/prisma.service';

export type TimerKind = 'quote-expiry' | 'unpaid-expiry' | 'complete-after-delivery' | 'scheduled-reminder' | 'scheduled-fallback';
export type TimerHandler = (kind: TimerKind, orderId: string) => Promise<void>;

export const QUEUE_NAME = 'order.timeouts';

/**
 * Saga timers (design 6.5 compensations):
 *  - quote-expiry: DRAFT/QUOTED older than 24 h -> CANCELLED
 *  - unpaid-expiry: AWAITING_PAYMENT for 30 min -> CANCELLED
 *  - complete-after-delivery: DELIVERED + 48 h dispute window -> COMPLETED
 *  - scheduled-reminder: T-24 h reminder for scheduled shipments (old feature)
 *  - scheduled-fallback: T-30 min emergency re-match of a scheduled order still in NO_DRIVER (old feature)
 * BullMQ delayed jobs do the work; a periodic DB sweep catches anything a lost job missed.
 * Each handler re-checks the order state, so running twice is harmless.
 */
@Injectable()
export class OrderTimers implements OnApplicationBootstrap, OnModuleDestroy {
  private queue?: Queue;
  private worker?: Worker;
  private connection?: Redis;
  private sweepTimer?: NodeJS.Timeout;
  private handler: TimerHandler = async () => undefined;

  constructor(private readonly prisma: PrismaService) {}

  setHandler(handler: TimerHandler): void {
    this.handler = handler;
  }

  onApplicationBootstrap(): void {
    if (!config.TIMERS_ENABLED) return;
    try {
      this.connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: false });
      this.connection.on('error', (err) => logger.debug({ err: err.message }, 'BullMQ redis error'));
      this.queue = new Queue(QUEUE_NAME, { connection: this.connection });
      this.worker = new Worker(QUEUE_NAME, async (job: Job) => this.handler(job.name as TimerKind, job.data.orderId), {
        connection: this.connection.duplicate(),
        concurrency: 5,
      });
      this.worker.on('failed', (job, err) => logger.warn({ jobId: job?.id, err: err.message }, 'Order timer job failed'));
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'BullMQ unavailable; relying on the DB sweep');
    }
    this.sweepTimer = setInterval(() => void this.sweep(), config.SWEEP_INTERVAL_SECONDS * 1000);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
    await this.connection?.quit().catch(() => undefined);
  }

  /** Schedules a timer. Job id is deterministic so re-scheduling never duplicates. */
  async schedule(kind: TimerKind, orderId: string, runAt: Date): Promise<void> {
    if (!this.queue) return;
    const delay = Math.max(0, runAt.getTime() - Date.now());
    const jobId = `${kind}:${orderId}:${runAt.getTime()}`;
    try {
      await this.queue.add(kind, { orderId }, { jobId, delay, removeOnComplete: 1000, removeOnFail: 1000, attempts: 3, backoff: { type: 'exponential', delay: 1000 } });
    } catch (err: any) {
      logger.warn({ kind, orderId, err: err?.message }, 'Could not schedule order timer (sweep will catch it)');
    }
  }

  /** DB backstop: finds overdue orders and runs the same handlers. Exposed for tests. */
  async sweep(now = new Date()): Promise<number> {
    let handled = 0;
    try {
      const unpaidCutoff = new Date(now.getTime() - config.UNPAID_TIMEOUT_MINUTES * 60_000);
      const deliveredCutoff = new Date(now.getTime() - config.DISPUTE_WINDOW_HOURS * 3_600_000);
      const fallbackHorizon = new Date(now.getTime() + config.SCHEDULED_FALLBACK_MINUTES * 60_000);
      const [expiredQuotes, unpaid, delivered, reminders, fallbacks] = await Promise.all([
        this.prisma.order.findMany({ where: { status: { in: [OrderStatus.DRAFT, OrderStatus.QUOTED] }, expiresAt: { lt: now } }, select: { id: true }, take: 200 }),
        this.prisma.order.findMany({ where: { status: OrderStatus.AWAITING_PAYMENT, checkoutAt: { lt: unpaidCutoff } }, select: { id: true }, take: 200 }),
        this.prisma.order.findMany({ where: { status: OrderStatus.DELIVERED, deliveredAt: { lt: deliveredCutoff } }, select: { id: true }, take: 200 }),
        this.prisma.order.findMany({
          where: {
            scheduleType: 'scheduled',
            reminderSentAt: null,
            pickupSchedule: { gt: now, lt: new Date(now.getTime() + 24 * 3_600_000) },
            status: { in: [OrderStatus.SEARCHING, OrderStatus.ASSIGNED] },
          },
          select: { id: true },
          take: 200,
        }),
        this.prisma.order.findMany({
          where: { scheduleType: 'scheduled', status: OrderStatus.NO_DRIVER, pickupSchedule: { gt: now, lt: fallbackHorizon } },
          select: { id: true },
          take: 200,
        }),
      ]);
      const run = async (kind: TimerKind, rows: { id: string }[]) => {
        for (const r of rows) {
          try {
            await this.handler(kind, r.id);
            handled += 1;
          } catch (err: any) {
            logger.warn({ kind, orderId: r.id, err: err?.message }, 'Sweep handler failed');
          }
        }
      };
      await run('quote-expiry', expiredQuotes);
      await run('unpaid-expiry', unpaid);
      await run('complete-after-delivery', delivered);
      await run('scheduled-reminder', reminders);
      await run('scheduled-fallback', fallbacks);
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'Order sweep failed');
    }
    return handled;
  }
}
