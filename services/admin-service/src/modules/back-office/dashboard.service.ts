import { Injectable } from '@nestjs/common';
import { config } from '../../config';
import { ClientsService } from '../../infra/clients.service';
import { PrismaService } from '../../infra/prisma.service';
import { DisputeService } from '../dispute/dispute.service';

const num = (...vals: unknown[]): number => {
  for (const v of vals) if (typeof v === 'number' && Number.isFinite(v)) return v;
  return 0;
};
const numOrNull = (...vals: unknown[]): number | null => {
  for (const v of vals) if (typeof v === 'number' && Number.isFinite(v)) return v;
  return null;
};

export interface DashboardData {
  summary: { activeOrders: number; onlineDrivers: number; todayRevenueSantim: number; openDisputes: number; currency: 'ETB' };
  overview: {
    fleet: { activeDrivers: number; totalDrivers: number; activeVehicles: number | null; totalVehicles: number | null };
    operations: { activeTrips: number; completedTrips: number; totalTrips: number };
    financials: { totalRevenueSantim: number; totalServiceFeeSantim: number; currency: 'ETB' };
    pendingActions: { pendingKycCases: number; pendingWithdrawals: number; openDisputes: number };
  };
  sources: Record<string, 'up' | 'unavailable'>;
  computedAt: string;
}

/** Pure mapping from the owners' stats answers to the dashboard shapes (kept testable). */
export function buildDashboard(
  s: { order: any | null; supply: any | null; trip: any | null; payment: any | null },
  openDisputes: number,
  now = new Date(),
): DashboardData {
  const o = s.order ?? {};
  const sp = s.supply ?? {};
  const t = s.trip ?? {};
  const p = s.payment ?? {};
  return {
    summary: {
      activeOrders: num(o.active, o.activeOrders),
      onlineDrivers: num(sp.online, sp.onlineDrivers),
      todayRevenueSantim: num(p.todayRevenueSantim),
      openDisputes,
      currency: 'ETB',
    },
    overview: {
      fleet: {
        activeDrivers: num(sp.online, sp.onlineDrivers),
        totalDrivers: num(sp.total, sp.totalDrivers),
        activeVehicles: numOrNull(sp.activeVehicles, sp.verifiedVehicles),
        totalVehicles: numOrNull(sp.totalVehicles),
      },
      operations: {
        activeTrips: num(t.active, t.activeTrips),
        completedTrips: num(t.completed, t.delivered, t.completedTrips),
        totalTrips: num(t.total, t.totalTrips),
      },
      financials: {
        totalRevenueSantim: num(p.totalRevenueSantim),
        totalServiceFeeSantim: num(p.totalPlatformFeeSantim, p.totalServiceFeeSantim),
        currency: 'ETB',
      },
      pendingActions: {
        pendingKycCases: num(sp.pendingKyc, sp.pendingKycCases),
        pendingWithdrawals: num(p.pendingWithdrawals),
        openDisputes,
      },
    },
    sources: {
      order: s.order ? 'up' : 'unavailable',
      supply: s.supply ? 'up' : 'unavailable',
      trip: s.trip ? 'up' : 'unavailable',
      payment: s.payment ? 'up' : 'unavailable',
    },
    computedAt: now.toISOString(),
  };
}

/**
 * Admin dashboard reads from short-lived snapshots (design 5.12). The snapshot is
 * refreshed every SNAPSHOT_REFRESH_SECONDS by a BullMQ job and recomputed on read
 * when older than SNAPSHOT_MAX_AGE_SECONDS. A down owner degrades to zeros.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clients: ClientsService,
    private readonly disputes: DisputeService,
  ) {}

  async compute(): Promise<DashboardData> {
    const soft = <T>(fn: () => Promise<T>) => this.clients.soft<T | null>(fn, null);
    const [order, supply, trip, payment, openDisputes] = await Promise.all([
      soft(() => this.clients.internal('order-service').get('/internal/orders/stats')),
      soft(() => this.clients.internal('supply-service').get('/internal/drivers/stats')),
      soft(() => this.clients.internal('trip-service').get('/internal/trips/stats')),
      soft(() => this.clients.internal('payment-service').get('/internal/payments/stats')),
      this.disputes.openCount(),
    ]);
    return buildDashboard({ order, supply, trip, payment }, openDisputes);
  }

  async refresh(): Promise<DashboardData> {
    const data = await this.compute();
    await this.prisma.dashboardSnapshot.create({ data: { key: 'summary', data: data as any } });
    await this.prisma.dashboardSnapshot.deleteMany({ where: { computedAt: { lt: new Date(Date.now() - 86_400_000) } } });
    return data;
  }

  async latest(): Promise<DashboardData> {
    const snap = await this.prisma.dashboardSnapshot.findFirst({ where: { key: 'summary' }, orderBy: { computedAt: 'desc' } });
    if (snap && Date.now() - snap.computedAt.getTime() < config.SNAPSHOT_MAX_AGE_SECONDS * 1000) {
      return snap.data as unknown as DashboardData;
    }
    return this.refresh();
  }

  /** Old GET /admin/analytics/revenue?range=7d|30d|90d|1y (daily series from Payment). */
  async revenue(range: string) {
    const r = ['7d', '30d', '90d', '1y'].includes(range) ? range : '30d';
    const stats: any = await this.clients.soft(() => this.clients.internal('payment-service').get('/internal/payments/stats', { params: { range: r, groupBy: 'day' } }), null);
    const daily: any[] = Array.isArray(stats?.daily) ? stats.daily : Array.isArray(stats?.dataPoints) ? stats.dataPoints : [];
    const dataPoints = daily.map((d) => ({
      date: String(d.date),
      grossRevenueSantim: num(d.grossRevenueSantim, d.revenueSantim),
      netPlatformFeeSantim: num(d.platformFeeSantim, d.netPlatformFeeSantim),
      tripCount: num(d.count, d.tripCount, d.paymentCount),
    }));
    return {
      range: r,
      currency: 'ETB',
      totalRevenueSantim: num(stats?.rangeRevenueSantim, dataPoints.reduce((a, d) => a + d.grossRevenueSantim, 0)),
      dataPoints,
      source: stats ? 'up' : 'unavailable',
    };
  }
}
