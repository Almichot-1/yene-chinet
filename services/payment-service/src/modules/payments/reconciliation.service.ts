import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { PaymentStatus } from '@yc/contracts';
import { config } from '../../config';
import { PrismaService } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import { LedgerService } from '../wallet/ledger.service';
import { PaymentsService } from './payments.service';

const QUEUE = 'payment.jobs';

/**
 * Background work (BullMQ, design 1.3 / 9.3):
 *  - refund reconciliation every 10 min (old reconcileRefunds: retry stuck/failed refunds,
 *    refund money that settled on a cancelled order),
 *  - nightly wallet balance rebuild from ledger entries (design 5.10),
 *  - daily reconciliation run: re-verify stale PENDING attempts with Chapa, check the
 *    trial balance and that every SUCCEEDED payment has its capture posting.
 */
@Injectable()
export class ReconciliationService implements OnApplicationBootstrap, OnModuleDestroy {
  private queue?: Queue;
  private worker?: Worker;
  private connection?: IORedis;

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly ledger: LedgerService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!config.JOBS_ENABLED) return;
    try {
      this.connection = new IORedis(config.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: false });
      this.connection.on('error', () => undefined);
      this.queue = new Queue(QUEUE, { connection: this.connection });
      this.worker = new Worker(
        QUEUE,
        async (job) => {
          if (job.name === 'refund-reconcile') return this.reconcileRefunds();
          if (job.name === 'balance-rebuild') return this.ledger.rebuildWalletBalances();
          if (job.name === 'daily-reconciliation') return this.dailyReconciliation();
          return null;
        },
        { connection: this.connection, concurrency: 1 },
      );
      this.worker.on('failed', (job, err) => logger.error({ job: job?.name, err: err?.message }, 'Payment job failed'));
      await this.queue.add('refund-reconcile', {}, { repeat: { every: config.REFUND_RECONCILE_EVERY_MINUTES * 60_000 }, jobId: 'refund-reconcile', removeOnComplete: 50, removeOnFail: 50 });
      await this.queue.add('balance-rebuild', {}, { repeat: { pattern: '0 2 * * *' }, jobId: 'balance-rebuild', removeOnComplete: 20, removeOnFail: 20 });
      await this.queue.add('daily-reconciliation', {}, { repeat: { pattern: '0 3 * * *' }, jobId: 'daily-reconciliation', removeOnComplete: 20, removeOnFail: 20 });
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'Background jobs not started (Redis unavailable?)');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
    this.connection?.disconnect();
  }

  /** Returns the number of cases handled. Safe to run any time. */
  async reconcileRefunds(): Promise<number> {
    const run = await this.prisma.reconciliationRun.create({ data: { kind: 'REFUNDS' } });
    let handled = 0;
    let checked = 0;
    const details: Record<string, unknown>[] = [];
    try {
      const open = await this.prisma.refund.findMany({ where: { status: { in: ['PENDING', 'FAILED'] } }, orderBy: { createdAt: 'asc' }, take: 100 });
      for (const r of open) {
        checked += 1;
        try {
          await this.payments.executeRefund(r.id);
          handled += 1;
        } catch (err: any) {
          details.push({ refundId: r.id, error: err?.message });
        }
      }
      const paidOnCancelled = await this.prisma.payment.findMany({
        where: { status: { in: [PaymentStatus.SUCCEEDED, PaymentStatus.PARTIALLY_REFUNDED] }, orderCancelledAt: { not: null } },
        take: 100,
      });
      for (const p of paidOnCancelled) {
        checked += 1;
        try {
          await this.payments.refund(p.id, { source: 'ORDER_CANCELLED', reason: 'Order cancelled (reconciliation)' });
          handled += 1;
        } catch (err: any) {
          details.push({ paymentId: p.id, error: err?.message });
        }
      }
      await this.prisma.reconciliationRun.update({
        where: { id: run.id },
        data: { status: 'COMPLETED', checkedCount: checked, fixedCount: handled, mismatchCount: details.length, details: details as any, finishedAt: new Date() },
      });
    } catch (err: any) {
      await this.prisma.reconciliationRun.update({ where: { id: run.id }, data: { status: 'FAILED', details: { error: err?.message } as any, finishedAt: new Date() } });
      throw err;
    }
    if (handled) logger.info({ handled }, 'Refund reconciliation completed');
    return handled;
  }

  async dailyReconciliation() {
    const run = await this.prisma.reconciliationRun.create({ data: { kind: 'DAILY' } });
    const mismatches: Record<string, unknown>[] = [];
    let checked = 0;
    let fixed = 0;
    try {
      const stale = await this.prisma.paymentAttempt.findMany({
        where: { status: 'INITIATED', createdAt: { lt: new Date(Date.now() - 15 * 60_000) } },
        take: 200,
      });
      for (const a of stale) {
        checked += 1;
        const outcome = await this.payments.settle(a.txRef, 'reconcile').catch(() => 'PENDING');
        if (outcome === 'SUCCEEDED' || outcome === 'FAILED') fixed += 1;
      }
      const succeeded = await this.prisma.payment.findMany({
        where: { status: { in: [PaymentStatus.SUCCEEDED, PaymentStatus.PARTIALLY_REFUNDED, PaymentStatus.REFUNDED, PaymentStatus.REFUND_PENDING] } },
      });
      for (const p of succeeded) {
        checked += 1;
        const capture = await this.prisma.ledgerTransaction.findUnique({ where: { reference: `capture:${p.id}` } });
        if (!capture) mismatches.push({ paymentId: p.id, problem: 'SUCCEEDED payment without capture posting' });
      }
      const tb = await this.ledger.trialBalance();
      if (!tb.balanced) mismatches.push({ problem: 'Trial balance does not balance', debits: tb.debitsSantim, credits: tb.creditsSantim });
      const rebuilt = await this.ledger.rebuildWalletBalances();
      if (rebuilt.fixed) mismatches.push({ problem: 'Cached wallet balances differed from entries', fixed: rebuilt.fixed });
      const summary = { trialBalance: { debitsSantim: tb.debitsSantim, creditsSantim: tb.creditsSantim, balanced: tb.balanced }, mismatches };
      return this.prisma.reconciliationRun.update({
        where: { id: run.id },
        data: { status: 'COMPLETED', checkedCount: checked, mismatchCount: mismatches.length, fixedCount: fixed, details: summary as any, finishedAt: new Date() },
      });
    } catch (err: any) {
      await this.prisma.reconciliationRun.update({ where: { id: run.id }, data: { status: 'FAILED', details: { error: err?.message } as any, finishedAt: new Date() } });
      throw err;
    }
  }

  async report(limit = 30) {
    const runs = await this.prisma.reconciliationRun.findMany({ orderBy: { startedAt: 'desc' }, take: limit });
    const tb = await this.ledger.trialBalance();
    const [succeededAgg, refundedAgg] = await Promise.all([
      this.prisma.payment.aggregate({ where: { status: { in: [PaymentStatus.SUCCEEDED, PaymentStatus.PARTIALLY_REFUNDED, PaymentStatus.REFUNDED, PaymentStatus.REFUND_PENDING] } }, _sum: { amountSantim: true }, _count: { _all: true } }),
      this.prisma.payment.aggregate({ _sum: { refundedSantim: true } }),
    ]);
    return {
      totals: {
        collectedSantim: succeededAgg._sum.amountSantim ?? 0,
        paymentsCount: succeededAgg._count?._all ?? 0,
        refundedSantim: refundedAgg._sum.refundedSantim ?? 0,
        currency: 'ETB',
      },
      trialBalance: { debitsSantim: tb.debitsSantim, creditsSantim: tb.creditsSantim, balanced: tb.balanced },
      runs,
    };
  }

  /** GET /internal/payments/stats (admin dashboard "today revenue"). */
  async stats() {
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    const [today, pendingWithdrawals, revenueAccount] = await Promise.all([
      this.prisma.payment.aggregate({
        where: { succeededAt: { gte: since } },
        _sum: { amountSantim: true },
        _count: { _all: true },
      }),
      this.prisma.withdrawal.count({ where: { status: 'PENDING' } }),
      this.prisma.ledgerAccount.findUnique({ where: { code: 'PLATFORM_REVENUE' } }),
    ]);
    let todayPlatformRevenueSantim = 0;
    if (revenueAccount) {
      const agg = await this.prisma.ledgerEntry.aggregate({
        where: { accountId: revenueAccount.id, direction: 'CREDIT', createdAt: { gte: since } },
        _sum: { amountSantim: true },
      });
      todayPlatformRevenueSantim = agg._sum.amountSantim ?? 0;
    }
    return {
      todayRevenueSantim: today._sum.amountSantim ?? 0,
      todayPaymentsCount: today._count?._all ?? 0,
      todayPlatformRevenueSantim,
      pendingWithdrawals,
      currency: 'ETB',
    };
  }
}
