import { Outbox } from '@yc/kafka-kit';
import { config as env } from '../../config';
import { PrismaService } from '../../infra/prisma.service';
import { DEFAULT_MATCH_CONFIG, MatchConfig, normalizeConfig } from './match-config';
import type {
  AcceptOutcome,
  AttemptInput,
  AttemptRecord,
  ConfigVersion,
  CreateRunInput,
  DriverScoreRecord,
  MatchingRepository,
  NewOffer,
  OfferRecord,
  RejectOutcome,
  RunRecord,
  ScoreCounter,
} from './repository';

class TakenError extends Error {}

const isUniqueViolation = (err: any): boolean =>
  err?.code === 'P2002' || /unique constraint|offers_one_accepted_per_order/i.test(String(err?.message ?? ''));

/** Prisma implementation (matching_db). */
export class PrismaMatchingRepository implements MatchingRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: Outbox,
  ) {}

  // ------------------------------------------------------------- config

  async getConfig(): Promise<ConfigVersion> {
    const row = await this.prisma.matchConfig.findFirst({ orderBy: { version: 'desc' } });
    if (!row) return { version: 0, config: { ...DEFAULT_MATCH_CONFIG, city: env.MATCHING_CITY }, updatedBy: null, reason: null, createdAt: null };
    return { version: row.version, config: normalizeConfig(row.config), updatedBy: row.updatedBy, reason: row.reason, createdAt: row.createdAt };
  }

  async saveConfig(config: MatchConfig, updatedBy: string, reason: string): Promise<ConfigVersion> {
    return this.prisma.$transaction(async (tx) => {
      const last = await tx.matchConfig.findFirst({ orderBy: { version: 'desc' }, select: { version: true } });
      const row = await tx.matchConfig.create({
        data: { version: (last?.version ?? 0) + 1, config: config as any, updatedBy, reason },
      });
      return { version: row.version, config, updatedBy, reason, createdAt: row.createdAt };
    });
  }

  async configHistory(limit: number): Promise<ConfigVersion[]> {
    const rows = await this.prisma.matchConfig.findMany({ orderBy: { version: 'desc' }, take: limit });
    return rows.map((r) => ({ version: r.version, config: normalizeConfig(r.config), updatedBy: r.updatedBy, reason: r.reason, createdAt: r.createdAt }));
  }

  // ------------------------------------------------------------- runs

  async createRun(input: CreateRunInput): Promise<RunRecord> {
    try {
      return (await this.prisma.matchRun.create({ data: { ...input, orderSnapshot: (input.orderSnapshot ?? undefined) as any } })) as RunRecord;
    } catch (err) {
      // One RUNNING run per order (partial unique index): return the existing one.
      if (isUniqueViolation(err)) {
        const existing = await this.findRunningRun(input.orderId);
        if (existing) return existing;
      }
      throw err;
    }
  }

  async getRun(runId: string): Promise<RunRecord | null> {
    return (await this.prisma.matchRun.findUnique({ where: { id: runId } })) as RunRecord | null;
  }

  async findRunningRun(orderId: string): Promise<RunRecord | null> {
    return (await this.prisma.matchRun.findFirst({ where: { orderId, status: 'RUNNING' } })) as RunRecord | null;
  }

  async latestRun(orderId: string): Promise<RunRecord | null> {
    return (await this.prisma.matchRun.findFirst({ where: { orderId }, orderBy: { createdAt: 'desc' } })) as RunRecord | null;
  }

  async listRunsWithDetails(orderId: string) {
    const rows = await this.prisma.matchRun.findMany({
      where: { orderId },
      orderBy: { createdAt: 'asc' },
      include: { offers: { orderBy: { createdAt: 'asc' } }, attempts: { orderBy: [{ batch: 'asc' }, { createdAt: 'asc' }] } },
    });
    return rows as unknown as (RunRecord & { offers: OfferRecord[]; attempts: AttemptRecord[] })[];
  }

  async runningRunsInCity(city: string, limit: number): Promise<RunRecord[]> {
    return (await this.prisma.matchRun.findMany({
      where: { status: 'RUNNING', pickupCity: { equals: city, mode: 'insensitive' } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    })) as RunRecord[];
  }

  async claimNextBatch(runId: string, fromBatch: number): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const pending = await tx.offer.count({ where: { runId, status: 'PENDING' } });
      if (pending > 0) return false;
      const r = await tx.matchRun.updateMany({ where: { id: runId, status: 'RUNNING', batch: fromBatch }, data: { batch: fromBatch + 1 } });
      return r.count === 1;
    });
  }

  async insertBatch(run: RunRecord, batch: number, attempts: AttemptInput[], offers: NewOffer[]): Promise<OfferRecord[]> {
    return this.prisma.$transaction(async (tx) => {
      if (attempts.length) {
        await tx.offerAttempt.createMany({
          data: attempts.map((a) => ({
            runId: run.id,
            orderId: run.orderId,
            batch,
            driverId: a.driverId,
            radiusKm: a.radiusKm,
            distanceKm: a.distanceKm ?? null,
            score: a.score ?? null,
            factors: (a.factors ?? undefined) as any,
            outcome: a.outcome,
            reason: a.reason ?? null,
          })),
        });
      }
      const created: OfferRecord[] = [];
      for (const o of offers) {
        const row = (await tx.offer.create({
          data: { orderId: run.orderId, runId: run.id, batch, status: 'PENDING', currency: 'ETB', ...o },
        })) as OfferRecord;
        created.push(row);
        await this.outbox.add(
          tx,
          'matching.offer_created',
          {
            offerId: row.id,
            orderId: run.orderId,
            driverId: row.driverId,
            expiresAt: row.expiresAt.toISOString(),
            ...(row.priceSantim != null ? { priceSantim: row.priceSantim } : {}),
            distanceKm: Math.round(row.distanceToPickupMeters / 100) / 10,
          },
          { aggregateId: run.orderId, aggregateType: 'order' },
        );
        await tx.driverScore.upsert({
          where: { driverId: row.driverId },
          create: { driverId: row.driverId, offersReceived: 1 },
          update: { offersReceived: { increment: 1 } },
        });
      }
      return created;
    });
  }

  async offeredDriverIds(runId: string): Promise<Set<string>> {
    const rows = await this.prisma.offer.findMany({ where: { runId }, select: { driverId: true } });
    return new Set(rows.map((r) => r.driverId));
  }

  async pendingCount(runId: string): Promise<number> {
    return this.prisma.offer.count({ where: { runId, status: 'PENDING' } });
  }

  async exhaustRun(runId: string, reason: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const run = await tx.matchRun.findUnique({ where: { id: runId } });
      if (!run || run.status !== 'RUNNING') return false;
      const r = await tx.matchRun.updateMany({
        where: { id: runId, status: 'RUNNING' },
        data: { status: 'EXHAUSTED', failureReason: reason, finishedAt: new Date() },
      });
      if (r.count === 0) return false;
      await this.outbox.add(tx, 'matching.offer_exhausted', { orderId: run.orderId, attempts: run.batch }, { aggregateId: run.orderId, aggregateType: 'order' });
      return true;
    });
  }

  // ------------------------------------------------------------- offers

  async acceptOffer(offerId: string, driverId: string, now: Date): Promise<AcceptOutcome> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const offer = (await tx.offer.findUnique({ where: { id: offerId } })) as OfferRecord | null;
        if (!offer) return { kind: 'NOT_FOUND' } as const;
        if (offer.driverId !== driverId) return { kind: 'FORBIDDEN' } as const;
        if (offer.status === 'ACCEPTED') return { kind: 'IDEMPOTENT', offer } as const;
        if (offer.status === 'CANCELLED' && offer.cancelReason === 'TAKEN') return { kind: 'TAKEN' } as const;
        if (offer.status !== 'PENDING') return { kind: 'NOT_ACTIVE', status: offer.status } as const;
        if (offer.expiresAt <= now) return { kind: 'EXPIRED' } as const;

        const claimed = await tx.offer.updateMany({
          where: { id: offerId, status: 'PENDING', expiresAt: { gt: now } },
          data: { status: 'ACCEPTED', respondedAt: now },
        });
        if (claimed.count === 0) throw new TakenError();

        // The run row acts as the per-order mutex; the partial unique index is the hard guarantee.
        const runClaim = await tx.matchRun.updateMany({
          where: { id: offer.runId, status: 'RUNNING' },
          data: { status: 'ASSIGNED', assignedDriverId: driverId, assignedOfferId: offerId, finishedAt: now },
        });
        if (runClaim.count === 0) throw new TakenError();

        const others = (await tx.offer.findMany({ where: { orderId: offer.orderId, status: 'PENDING', id: { not: offerId } } })) as OfferRecord[];
        if (others.length) {
          await tx.offer.updateMany({
            where: { id: { in: others.map((o) => o.id) }, status: 'PENDING' },
            data: { status: 'CANCELLED', cancelReason: 'TAKEN', respondedAt: now },
          });
        }
        await tx.driverScore.upsert({
          where: { driverId },
          create: { driverId, offersAccepted: 1 },
          update: { offersAccepted: { increment: 1 } },
        });
        await this.outbox.add(
          tx,
          'matching.offer_accepted',
          { offerId, orderId: offer.orderId, driverId, vehicleId: offer.vehicleId },
          { aggregateId: offer.orderId, aggregateType: 'order' },
        );
        const run = (await tx.matchRun.findUnique({ where: { id: offer.runId } })) as RunRecord;
        const accepted = (await tx.offer.findUnique({ where: { id: offerId } })) as OfferRecord;
        return { kind: 'ACCEPTED', offer: accepted, cancelled: others.map((o) => ({ ...o, status: 'CANCELLED' })), run } as const;
      });
    } catch (err) {
      if (err instanceof TakenError || isUniqueViolation(err)) {
        const current = await this.getOffer(offerId);
        if (current?.status === 'ACCEPTED' && current.driverId === driverId) return { kind: 'IDEMPOTENT', offer: current };
        if (current && current.status === 'PENDING' && current.expiresAt <= now) return { kind: 'EXPIRED' };
        return { kind: 'TAKEN' };
      }
      throw err;
    }
  }

  async rejectOffer(offerId: string, driverId: string, reason: string | null, now: Date): Promise<RejectOutcome> {
    return this.prisma.$transaction(async (tx) => {
      const offer = (await tx.offer.findUnique({ where: { id: offerId } })) as OfferRecord | null;
      if (!offer) return { kind: 'NOT_FOUND' } as const;
      if (offer.driverId !== driverId) return { kind: 'FORBIDDEN' } as const;
      if (offer.status !== 'PENDING') return { kind: 'NOT_ACTIVE', status: offer.status } as const;
      const r = await tx.offer.updateMany({ where: { id: offerId, status: 'PENDING' }, data: { status: 'REJECTED', rejectReason: reason, respondedAt: now } });
      if (r.count === 0) return { kind: 'NOT_ACTIVE', status: 'CHANGED' } as const;
      await tx.driverScore.upsert({ where: { driverId }, create: { driverId, offersRejected: 1 }, update: { offersRejected: { increment: 1 } } });
      await this.outbox.add(
        tx,
        'matching.offer_rejected',
        { offerId, orderId: offer.orderId, driverId, reason },
        { aggregateId: offer.orderId, aggregateType: 'order' },
      );
      const pendingLeft = await tx.offer.count({ where: { runId: offer.runId, status: 'PENDING' } });
      return { kind: 'REJECTED', offer: { ...offer, status: 'REJECTED', rejectReason: reason, respondedAt: now }, pendingLeft } as const;
    });
  }

  async expireDue(runId: string, now: Date): Promise<OfferRecord[]> {
    return this.prisma.$transaction(async (tx) => {
      const due = (await tx.offer.findMany({ where: { runId, status: 'PENDING', expiresAt: { lte: now } } })) as OfferRecord[];
      if (!due.length) return [];
      await tx.offer.updateMany({ where: { id: { in: due.map((o) => o.id) }, status: 'PENDING' }, data: { status: 'EXPIRED', respondedAt: now } });
      for (const o of due) {
        await tx.driverScore.upsert({ where: { driverId: o.driverId }, create: { driverId: o.driverId, offersExpired: 1 }, update: { offersExpired: { increment: 1 } } });
      }
      return due.map((o) => ({ ...o, status: 'EXPIRED' }));
    });
  }

  async runsWithOverdueOffers(now: Date, limit: number): Promise<string[]> {
    const rows = await this.prisma.offer.findMany({
      where: { status: 'PENDING', expiresAt: { lt: now } },
      select: { runId: true },
      distinct: ['runId'],
      take: limit,
    });
    return rows.map((r) => r.runId);
  }

  async cancelOrder(orderId: string, reason: string, now: Date): Promise<OfferRecord[]> {
    return this.prisma.$transaction(async (tx) => {
      await tx.matchRun.updateMany({ where: { orderId, status: 'RUNNING' }, data: { status: 'CANCELLED', failureReason: reason, finishedAt: now } });
      const pending = (await tx.offer.findMany({ where: { orderId, status: 'PENDING' } })) as OfferRecord[];
      if (pending.length) {
        await tx.offer.updateMany({ where: { id: { in: pending.map((o) => o.id) } }, data: { status: 'CANCELLED', cancelReason: reason, respondedAt: now } });
      }
      return pending.map((o) => ({ ...o, status: 'CANCELLED', cancelReason: reason }));
    });
  }

  async getOffer(offerId: string): Promise<OfferRecord | null> {
    return (await this.prisma.offer.findUnique({ where: { id: offerId } })) as OfferRecord | null;
  }

  async activeDriverOffers(driverId: string, now: Date): Promise<OfferRecord[]> {
    return (await this.prisma.offer.findMany({
      where: { driverId, status: 'PENDING', expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
    })) as OfferRecord[];
  }

  async listDriverOffers(driverId: string, statuses: string[] | null, skip: number, take: number) {
    const where = { driverId, ...(statuses?.length ? { status: { in: statuses } } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.offer.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
      this.prisma.offer.count({ where }),
    ]);
    return { items: items as OfferRecord[], total };
  }

  async runsByIds(ids: string[]): Promise<Map<string, RunRecord>> {
    if (!ids.length) return new Map();
    const rows = (await this.prisma.matchRun.findMany({ where: { id: { in: [...new Set(ids)] } } })) as RunRecord[];
    return new Map(rows.map((r) => [r.id, r]));
  }

  // ------------------------------------------------------------- scores

  async getScores(driverIds: string[]): Promise<Map<string, DriverScoreRecord>> {
    if (!driverIds.length) return new Map();
    const rows = await this.prisma.driverScore.findMany({ where: { driverId: { in: driverIds } } });
    return new Map(rows.map((r) => [r.driverId, r as DriverScoreRecord]));
  }

  async incrementScore(driverId: string, counter: ScoreCounter, extra: Partial<Pick<DriverScoreRecord, 'lastTripEndedAt' | 'cancelledRecently'>> = {}): Promise<void> {
    const flags: any = { ...extra };
    if (extra.cancelledRecently) flags.cancelledRecentlyAt = new Date();
    await this.prisma.driverScore.upsert({
      where: { driverId },
      create: { driverId, [counter]: 1, ...flags },
      update: { [counter]: { increment: 1 }, ...flags },
    });
  }

  async setRating(driverId: string, ratingAvg: number, ratingCount: number): Promise<void> {
    await this.prisma.driverScore.upsert({ where: { driverId }, create: { driverId, ratingAvg, ratingCount }, update: { ratingAvg, ratingCount } });
  }

  async addRating(driverId: string, rating: number): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const cur = await tx.driverScore.findUnique({ where: { driverId } });
      const count = (cur?.ratingCount ?? 0) + 1;
      const avg = ((cur?.ratingAvg ?? 0) * (cur?.ratingCount ?? 0) + rating) / count;
      await tx.driverScore.upsert({ where: { driverId }, create: { driverId, ratingAvg: avg, ratingCount: count }, update: { ratingAvg: avg, ratingCount: count } });
    });
  }

  async clearCancelledRecently(before: Date): Promise<number> {
    const r = await this.prisma.driverScore.updateMany({
      where: { cancelledRecently: true, cancelledRecentlyAt: { lt: before } },
      data: { cancelledRecently: false },
    });
    return r.count;
  }
}
