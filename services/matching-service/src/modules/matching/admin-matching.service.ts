import { Inject, Injectable } from '@nestjs/common';
import { ApiError, PageParams } from '@yc/contracts';
import { PrismaService } from '../../infra/prisma.service';
import { GEO_PORT, GeoPort, MATCHING_REPOSITORY } from '../../infra/ports';
import { mergeConfig } from './match-config';
import type { MatchingRepository } from './repository';
import { SURGE_SERVICE } from './tokens';
import type { SurgeService } from './surge.service';

/** Back-office queries for matching (config, surge, runs, match logs, metrics). */
@Injectable()
export class AdminMatchingService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(MATCHING_REPOSITORY) private readonly repo: MatchingRepository,
    @Inject(SURGE_SERVICE) private readonly surge: SurgeService,
    @Inject(GEO_PORT) private readonly geo: GeoPort,
  ) {}

  async getConfig() {
    const [current, history] = await Promise.all([this.repo.getConfig(), this.repo.configHistory(10)]);
    return { ...current, history: history.map((h) => ({ version: h.version, updatedBy: h.updatedBy, reason: h.reason, createdAt: h.createdAt })) };
  }

  async updateConfig(patch: any, actorId: string) {
    const { reason, ...rest } = patch;
    const current = await this.repo.getConfig();
    let next;
    try {
      next = mergeConfig(current.config, rest);
    } catch (err: any) {
      throw ApiError.badRequest('Invalid matching configuration', { issues: err?.issues ?? String(err) });
    }
    const w = next.weights;
    if (w.distance + w.rating + w.completedTrips + w.vehicleFit + w.idleTime <= 0) {
      throw ApiError.unprocessable('At least one scoring weight must be positive', 'INVALID_WEIGHTS');
    }
    return this.repo.saveConfig(next, actorId, reason);
  }

  async listSurge() {
    const cfg = (await this.repo.getConfig()).config;
    const [rules, state] = await Promise.all([
      this.prisma.surgeRule.findMany({ orderBy: [{ city: 'asc' }, { createdAt: 'desc' }] }),
      this.surge.current(cfg.city),
    ]);
    return { rules, current: state, defaultRule: rules.length ? null : { city: cfg.city, ...(this.surge.constructor as any).DEFAULT_RULE } };
  }

  async upsertSurge(body: any, actorId: string) {
    const data = {
      city: body.city,
      name: body.name,
      minOpenOrders: body.minOpenOrders,
      maxOnlineDrivers: body.maxOnlineDrivers,
      multiplierBps: body.multiplierBps,
      active: body.active,
      startsAt: body.startsAt ? new Date(body.startsAt) : null,
      endsAt: body.endsAt ? new Date(body.endsAt) : null,
    };
    if (body.id) {
      const exists = await this.prisma.surgeRule.findUnique({ where: { id: body.id } });
      if (!exists) throw ApiError.notFound('Surge rule not found', 'SURGE_RULE_NOT_FOUND');
      return this.prisma.surgeRule.update({ where: { id: body.id }, data });
    }
    return this.prisma.surgeRule.create({ data: { ...data, createdBy: actorId } });
  }

  async runs(orderId: string) {
    const runs = await this.repo.listRunsWithDetails(orderId);
    return runs.map((r) => ({
      id: r.id,
      orderId: r.orderId,
      status: r.status,
      source: r.source,
      batch: r.batch,
      maxBatches: r.maxBatches,
      assignedDriverId: r.assignedDriverId,
      failureReason: r.failureReason,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      offers: r.offers,
      attempts: r.attempts,
    }));
  }

  /** Old admin GET /admin/match-logs: one row per driver considered. */
  async matchLogs(filter: { orderId?: string; driverId?: string; outcome?: string }, page: PageParams) {
    const where: any = {};
    if (filter.orderId) where.orderId = filter.orderId;
    if (filter.driverId) where.driverId = filter.driverId;
    if (filter.outcome) where.outcome = filter.outcome;
    const [items, total] = await Promise.all([
      this.prisma.offerAttempt.findMany({ where, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.offerAttempt.count({ where }),
    ]);
    return { items, total };
  }

  /** Old ops metrics (monitoring.service): outcomes, time to match, acceptance rate, presence, surge. */
  async metrics() {
    const since = new Date(Date.now() - 86_400_000);
    const cfg = (await this.repo.getConfig()).config;
    const [byStatus, offerStatus, assigned, online, surge] = await Promise.all([
      this.prisma.matchRun.groupBy({ by: ['status'], _count: { _all: true }, where: { createdAt: { gte: since } } }),
      this.prisma.offer.groupBy({ by: ['status'], _count: { _all: true }, where: { createdAt: { gte: since } } }),
      this.prisma.matchRun.findMany({ where: { status: 'ASSIGNED', createdAt: { gte: since } }, select: { startedAt: true, finishedAt: true }, take: 1000 }),
      this.geo.onlineCount(cfg.city).catch(() => null),
      this.surge.current(cfg.city),
    ]);
    const runs = Object.fromEntries(byStatus.map((r) => [r.status, r._count._all]));
    const offers = Object.fromEntries(offerStatus.map((r) => [r.status, r._count._all]));
    const durations = assigned.filter((r) => r.finishedAt).map((r) => r.finishedAt!.getTime() - r.startedAt.getTime());
    const answered = (offers.ACCEPTED ?? 0) + (offers.REJECTED ?? 0) + (offers.EXPIRED ?? 0);
    const finishedRuns = (runs.ASSIGNED ?? 0) + (runs.EXHAUSTED ?? 0);
    return {
      window: '24h',
      runs,
      offers,
      avgTimeToMatchSeconds: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length / 1000) : null,
      offerAcceptanceRate: answered ? Math.round(((offers.ACCEPTED ?? 0) / answered) * 1000) / 1000 : null,
      noDriverRate: finishedRuns ? Math.round(((runs.EXHAUSTED ?? 0) / finishedRuns) * 1000) / 1000 : null,
      onlineDrivers: online,
      surge,
    };
  }
}
