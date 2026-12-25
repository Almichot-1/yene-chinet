import Redis from 'ioredis';

/**
 * Live driver state in Redis (CONVENTIONS §8, design 5.5):
 *   drivers:online:<city>   GEO set, member = driverId
 *   driver:{id}:status      "ONLINE", TTL 90 s (refreshed by heartbeat/location)
 *   driver:{id}:loc         JSON {lat,lng,heading,speed,at}, TTL 90 s
 *   driver_lock:{id}        orderId, TTL 35 s (Matching locks through Supply)
 * Redis is not the data owner; Postgres keeps the last known presence.
 */
export interface LivePosition {
  lat: number;
  lng: number;
  heading?: number | null;
  speed?: number | null;
  accuracy?: number | null;
  at?: string;
}

export interface NearbyDriver {
  driverId: string;
  distanceKm: number;
  lat: number;
  lng: number;
}

export interface PresenceStore {
  markOnline(driverId: string, city: string, pos: LivePosition, ttlSeconds: number): Promise<void>;
  markOffline(driverId: string, city: string): Promise<void>;
  isOnline(driverId: string): Promise<boolean>;
  onlineMap(driverIds: string[]): Promise<Map<string, boolean>>;
  getPosition(driverId: string): Promise<LivePosition | null>;
  members(city: string): Promise<string[]>;
  nearby(city: string, lat: number, lng: number, radiusKm: number, count: number): Promise<NearbyDriver[]>;
  lock(driverId: string, orderId: string, ttlSeconds: number): Promise<boolean>;
  unlock(driverId: string, orderId?: string): Promise<void>;
  lockedMap(driverIds: string[]): Promise<Map<string, string | null>>;
  ping(): Promise<void>;
}

export const geoKey = (city: string) => `drivers:online:${city}`;
export const statusKey = (id: string) => `driver:${id}:status`;
export const locKey = (id: string) => `driver:${id}:loc`;
export const lockKey = (id: string) => `driver_lock:${id}`;

const UNLOCK_IF_MATCH = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;

export class RedisPresenceStore implements PresenceStore {
  constructor(private readonly redis: Redis) {}

  async markOnline(driverId: string, city: string, pos: LivePosition, ttl: number): Promise<void> {
    const payload = JSON.stringify({ ...pos, at: pos.at ?? new Date().toISOString() });
    await this.redis
      .multi()
      .geoadd(geoKey(city), pos.lng, pos.lat, driverId)
      .set(statusKey(driverId), 'ONLINE', 'EX', ttl)
      .set(locKey(driverId), payload, 'EX', ttl)
      .exec();
  }

  async markOffline(driverId: string, city: string): Promise<void> {
    await this.redis.multi().zrem(geoKey(city), driverId).del(statusKey(driverId)).del(locKey(driverId)).exec();
  }

  async isOnline(driverId: string): Promise<boolean> {
    return (await this.redis.exists(statusKey(driverId))) === 1;
  }

  async onlineMap(ids: string[]): Promise<Map<string, boolean>> {
    const map = new Map<string, boolean>();
    if (!ids.length) return map;
    const res = await this.redis.mget(ids.map(statusKey));
    ids.forEach((id, i) => map.set(id, res[i] === 'ONLINE'));
    return map;
  }

  async getPosition(driverId: string): Promise<LivePosition | null> {
    const raw = await this.redis.get(locKey(driverId));
    return raw ? (JSON.parse(raw) as LivePosition) : null;
  }

  async members(city: string): Promise<string[]> {
    return this.redis.zrange(geoKey(city), 0, -1);
  }

  async nearby(city: string, lat: number, lng: number, radiusKm: number, count: number): Promise<NearbyDriver[]> {
    const raw = (await this.redis.call(
      'GEOSEARCH', geoKey(city), 'FROMLONLAT', String(lng), String(lat), 'BYRADIUS', String(radiusKm), 'km',
      'ASC', 'COUNT', String(count), 'WITHDIST', 'WITHCOORD',
    )) as [string, string, [string, string]][];
    return raw.map(([driverId, dist, [lo, la]]) => ({ driverId, distanceKm: Number(dist), lat: Number(la), lng: Number(lo) }));
  }

  async lock(driverId: string, orderId: string, ttl: number): Promise<boolean> {
    const ok = await this.redis.set(lockKey(driverId), orderId, 'EX', ttl, 'NX');
    if (ok === 'OK') return true;
    // Idempotent: the same order re-locking refreshes its own lock.
    const current = await this.redis.get(lockKey(driverId));
    if (current === orderId) {
      await this.redis.expire(lockKey(driverId), ttl);
      return true;
    }
    return false;
  }

  async unlock(driverId: string, orderId?: string): Promise<void> {
    if (orderId) await this.redis.eval(UNLOCK_IF_MATCH, 1, lockKey(driverId), orderId);
    else await this.redis.del(lockKey(driverId));
  }

  async lockedMap(ids: string[]): Promise<Map<string, string | null>> {
    const map = new Map<string, string | null>();
    if (!ids.length) return map;
    const res = await this.redis.mget(ids.map(lockKey));
    ids.forEach((id, i) => map.set(id, res[i]));
    return map;
  }

  async ping(): Promise<void> {
    await this.redis.ping();
  }
}

/** In-memory store with TTLs, used by unit tests and when Redis is unreachable at boot. */
export class MemoryPresenceStore implements PresenceStore {
  private readonly geo = new Map<string, Map<string, { lat: number; lng: number }>>();
  private readonly kv = new Map<string, { value: string; expiresAt: number }>();
  constructor(private readonly now: () => number = Date.now) {}

  private setKv(key: string, value: string, ttl: number) {
    this.kv.set(key, { value, expiresAt: this.now() + ttl * 1000 });
  }
  private getKv(key: string): string | null {
    const e = this.kv.get(key);
    if (!e) return null;
    if (e.expiresAt <= this.now()) {
      this.kv.delete(key);
      return null;
    }
    return e.value;
  }
  async markOnline(id: string, city: string, pos: LivePosition, ttl: number) {
    if (!this.geo.has(city)) this.geo.set(city, new Map());
    this.geo.get(city)!.set(id, { lat: pos.lat, lng: pos.lng });
    this.setKv(statusKey(id), 'ONLINE', ttl);
    this.setKv(locKey(id), JSON.stringify({ ...pos, at: pos.at ?? new Date(this.now()).toISOString() }), ttl);
  }
  async markOffline(id: string, city: string) {
    this.geo.get(city)?.delete(id);
    this.kv.delete(statusKey(id));
    this.kv.delete(locKey(id));
  }
  async isOnline(id: string) {
    return this.getKv(statusKey(id)) === 'ONLINE';
  }
  async onlineMap(ids: string[]) {
    return new Map(ids.map((id) => [id, this.getKv(statusKey(id)) === 'ONLINE'] as [string, boolean]));
  }
  async getPosition(id: string) {
    const raw = this.getKv(locKey(id));
    return raw ? JSON.parse(raw) : null;
  }
  async members(city: string) {
    return [...(this.geo.get(city)?.keys() ?? [])];
  }
  async nearby(city: string, lat: number, lng: number, radiusKm: number, count: number) {
    const { haversineKm } = await import('@yc/contracts');
    return [...(this.geo.get(city)?.entries() ?? [])]
      .map(([driverId, p]) => ({ driverId, lat: p.lat, lng: p.lng, distanceKm: haversineKm({ lat, lng }, p) }))
      .filter((d) => d.distanceKm <= radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, count);
  }
  async lock(id: string, orderId: string, ttl: number) {
    const cur = this.getKv(lockKey(id));
    if (cur && cur !== orderId) return false;
    this.setKv(lockKey(id), orderId, ttl);
    return true;
  }
  async unlock(id: string, orderId?: string) {
    const cur = this.getKv(lockKey(id));
    if (!orderId || cur === orderId) this.kv.delete(lockKey(id));
  }
  async lockedMap(ids: string[]) {
    return new Map(ids.map((id) => [id, this.getKv(lockKey(id))] as [string, string | null]));
  }
  async ping() {}
}

export const PRESENCE_STORE = Symbol('PRESENCE_STORE');
export const REDIS = Symbol('REDIS');
