import { randomUUID } from 'crypto';
import axios from 'axios';
import type Redis from 'ioredis';
import { haversineKm } from '@yc/contracts';
import { logger } from '../messaging.module';
import type { AcceptLockPort, FairnessPort, GeoCandidate, GeoPoint, GeoPort, TravelTimePort } from '../ports';

/** Redis GEO written by supply-service (CONVENTIONS §8). */
export class RedisGeoAdapter implements GeoPort {
  constructor(private readonly redis: Redis) {}

  async search(city: string, point: GeoPoint, radiusKm: number, limit: number): Promise<GeoCandidate[]> {
    const raw = (await this.redis.call(
      'GEOSEARCH',
      `drivers:online:${city}`,
      'FROMLONLAT',
      String(point.lng),
      String(point.lat),
      'BYRADIUS',
      String(radiusKm),
      'km',
      'ASC',
      'COUNT',
      String(limit),
      'WITHDIST',
      'WITHCOORD',
    )) as [string, string, [string, string]][];
    return (raw ?? []).map(([driverId, dist, coord]) => ({
      driverId,
      distanceKm: Number(dist),
      ...(coord ? { lng: Number(coord[0]), lat: Number(coord[1]) } : {}),
    }));
  }

  async onlineAmong(driverIds: string[]): Promise<Set<string>> {
    if (driverIds.length === 0) return new Set();
    const pipeline = this.redis.pipeline();
    for (const id of driverIds) pipeline.exists(`driver:${id}:status`);
    const res = (await pipeline.exec()) ?? [];
    return new Set(driverIds.filter((_, i) => Number(res[i]?.[1]) === 1));
  }

  async onlineCount(city: string): Promise<number> {
    return this.redis.zcard(`drivers:online:${city}`);
  }
}

/** Old DriverFairnessService: hourly job cap, cooldown, rejection/timeout counters. */
export class RedisFairnessAdapter implements FairnessPort {
  constructor(private readonly redis: Redis) {}

  async isRateLimited(driverId: string, maxHourlyJobs: number): Promise<boolean> {
    try {
      const v = await this.redis.get(`matching:hourly:${driverId}`);
      return (v ? parseInt(v, 10) : 0) >= maxHourlyJobs;
    } catch {
      return false;
    }
  }

  async inCooldown(driverId: string): Promise<boolean> {
    try {
      return (await this.redis.exists(`matching:cooldown:${driverId}`)) === 1;
    } catch {
      return false;
    }
  }

  async recordAccepted(driverId: string, cooldownMinutes: number): Promise<void> {
    const key = `matching:hourly:${driverId}`;
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.expire(key, 3600);
    if (cooldownMinutes > 0) await this.redis.set(`matching:cooldown:${driverId}`, '1', 'EX', cooldownMinutes * 60);
  }

  private async bump(prefix: string, driverId: string, warnAbove: number): Promise<void> {
    const day = new Date().toISOString().slice(0, 10);
    const key = `matching:${prefix}:${day}:${driverId}`;
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.expire(key, 86_400);
    if (count > warnAbove) logger.warn({ driverId, count }, `High ${prefix} count flagged`);
  }

  recordRejection(driverId: string): Promise<void> {
    return this.bump('rejections', driverId, 5);
  }

  recordTimeout(driverId: string): Promise<void> {
    return this.bump('timeouts', driverId, 3);
  }
}

export class RedisAcceptLockAdapter implements AcceptLockPort {
  constructor(private readonly redis: Redis) {}

  async acquire(orderId: string, ttlMs: number): Promise<string | null> {
    const token = randomUUID();
    const ok = await this.redis.set(`matching:accept:${orderId}`, token, 'PX', ttlMs, 'NX');
    return ok === 'OK' ? token : null;
  }

  async release(orderId: string, token: string): Promise<void> {
    await this.redis.eval(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
      1,
      `matching:accept:${orderId}`,
      token,
    );
  }
}

/** Old TravelTimeService: OSRM with a 60 s Redis cache, haversine fallback (120 s per km). */
export class OsrmTravelTimeAdapter implements TravelTimePort {
  constructor(
    private readonly redis: Redis | null,
    private readonly baseUrl?: string,
  ) {}

  async estimate(from: GeoPoint, to: GeoPoint) {
    const fallback = () => {
      const km = haversineKm(from, to);
      return { durationSeconds: Math.round(km * 120), distanceMeters: Math.round(km * 1000), source: 'haversine_approximation' };
    };
    if (!this.baseUrl) return fallback();
    const key = `matching:tt:${from.lat.toFixed(4)},${from.lng.toFixed(4)}:${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;
    try {
      const cached = this.redis ? await this.redis.get(key) : null;
      if (cached) return JSON.parse(cached);
      const { data } = await axios.get(
        `${this.baseUrl.replace(/\/$/, '')}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}`,
        { params: { overview: 'false' }, timeout: 2000, headers: { 'User-Agent': 'YeneChinet/1.0' } },
      );
      const route = data?.routes?.[0];
      if (!route) return fallback();
      const value = { durationSeconds: Math.round(Number(route.duration) || 0), distanceMeters: Math.round(Number(route.distance) || 0), source: 'osrm' };
      if (this.redis) await this.redis.set(key, JSON.stringify(value), 'EX', 60);
      return value;
    } catch {
      return fallback();
    }
  }
}
