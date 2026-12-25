import type Redis from 'ioredis';
import { createLogger } from '@yc/observability';
import { PrismaService } from '../../infra/prisma.service';
import type { GeoPort } from '../../infra/ports';

const log = createLogger({ service: 'matching-service', module: 'surge' });

export interface SurgeState {
  active: boolean;
  city: string;
  ruleId: string | null;
  ruleName: string | null;
  multiplierBps: number;
  openOrders: number;
  onlineDrivers: number;
  checkedAt: string;
}

/**
 * Surge detection (old SurgeService, job matching.surge.detect). The old rule
 * "more than 20 open orders and fewer than 5 online drivers" is the default when
 * no surge_rules row exists. The flag is informational (offers carry `surge: true`,
 * admins see it); matching does not change prices — pricing belongs to Order.
 */
export class SurgeService {
  static readonly DEFAULT_RULE = { minOpenOrders: 20, maxOnlineDrivers: 5, multiplierBps: 10000, name: 'Default (old engine)' };

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: Redis,
    private readonly geo: GeoPort,
  ) {}

  private key(city: string) {
    return `matching:surge:${city}`;
  }

  async detect(city: string): Promise<SurgeState> {
    const now = new Date();
    const [openOrders, onlineDrivers, rules] = await Promise.all([
      this.prisma.matchRun.count({ where: { status: 'RUNNING' } }),
      this.geo.onlineCount(city).catch(() => 0),
      this.prisma.surgeRule.findMany({
        where: { city, active: true, OR: [{ startsAt: null }, { startsAt: { lte: now } }], AND: [{ OR: [{ endsAt: null }, { endsAt: { gte: now } }] }] },
        orderBy: { multiplierBps: 'desc' },
      }),
    ]);
    const candidates = rules.length ? rules : [{ id: null as string | null, ...SurgeService.DEFAULT_RULE }];
    const hit = candidates.find((r) => openOrders > r.minOpenOrders && onlineDrivers < r.maxOnlineDrivers);
    const state: SurgeState = {
      active: !!hit,
      city,
      ruleId: (hit as any)?.id ?? null,
      ruleName: hit?.name ?? null,
      multiplierBps: hit?.multiplierBps ?? 10000,
      openOrders,
      onlineDrivers,
      checkedAt: now.toISOString(),
    };
    try {
      if (state.active) await this.redis.set(this.key(city), JSON.stringify(state), 'EX', 30 * 60);
      else await this.redis.del(this.key(city));
    } catch (err: any) {
      log.warn({ err: err?.message }, 'Could not store surge flag');
    }
    if (state.active) log.info({ city, openOrders, onlineDrivers }, 'Surge detected');
    return state;
  }

  async current(city: string): Promise<SurgeState | null> {
    try {
      const v = await this.redis.get(this.key(city));
      return v ? (JSON.parse(v) as SurgeState) : null;
    } catch {
      return null;
    }
  }

  async isSurge(city: string): Promise<boolean> {
    return !!(await this.current(city))?.active;
  }
}
