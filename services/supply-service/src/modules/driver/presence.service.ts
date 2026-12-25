import { Inject, Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ApiError } from '@yc/contracts';
import { Outbox } from '@yc/kafka-kit';
import { config } from '../../config';
import { PrismaService } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import { LivePosition, PRESENCE_STORE, PresenceStore } from '../../common/presence.store';

/**
 * Online state (design 5.5):
 * - Going online writes the position to GEO `drivers:online:<city>` and sets
 *   `driver:{id}:status` = ONLINE with TTL.
 * - The Driver App sends a heartbeat every 30 s; no heartbeat for 90 s means OFFLINE.
 * - KYC failures never block presence (design 9.4 failure isolation).
 */
@Injectable()
export class PresenceService implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: Outbox,
    @Inject(PRESENCE_STORE) private readonly store: PresenceStore,
  ) {}

  onApplicationBootstrap(): void {
    if (config.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.sweep().catch((err) => logger.warn({ err: err?.message }, 'Presence sweep failed')), config.PRESENCE_SWEEP_INTERVAL_MS);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async driverOrThrow(driverId: string) {
    const d = await this.prisma.driver.findUnique({ where: { id: driverId }, select: { id: true, city: true, approvalStatus: true, online: true } });
    if (!d) throw ApiError.notFound('Driver profile not found', 'DRIVER_NOT_FOUND');
    return d;
  }

  async goOnline(driverId: string, pos: LivePosition) {
    const d = await this.driverOrThrow(driverId);
    if (d.approvalStatus === 'SUSPENDED') throw ApiError.forbidden('Suspended drivers cannot go online', 'DRIVER_SUSPENDED');
    await this.store.markOnline(driverId, d.city, pos, config.PRESENCE_TTL_SECONDS);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.driver.update({ where: { id: driverId }, data: { online: true } });
      await tx.driverPresence.upsert({
        where: { driverId },
        create: { driverId, online: true, city: d.city, lat: pos.lat, lng: pos.lng, heading: pos.heading ?? null, speed: pos.speed ?? null, lastSeenAt: now, wentOnlineAt: now },
        update: { online: true, city: d.city, lat: pos.lat, lng: pos.lng, heading: pos.heading ?? null, speed: pos.speed ?? null, lastSeenAt: now, ...(d.online ? {} : { wentOnlineAt: now }) },
      });
      if (!d.online) {
        await this.outbox.add(tx, 'supply.driver_online', { driverId, at: now.toISOString(), position: { lat: pos.lat, lng: pos.lng } }, { aggregateId: driverId, aggregateType: 'driver' });
      }
    });
    return { online: true, at: now.toISOString(), heartbeatSeconds: 30, ttlSeconds: config.PRESENCE_TTL_SECONDS };
  }

  async goOffline(driverId: string, reason = 'DRIVER') {
    const d = await this.driverOrThrow(driverId);
    await this.store.markOffline(driverId, d.city);
    await this.setOfflineInDb(driverId, d.city, d.online, reason);
    return { online: false };
  }

  /** POST /drivers/me/location — heartbeat + GPS + heading. Refreshes the TTL. */
  async heartbeat(driverId: string, pos: LivePosition) {
    const d = await this.driverOrThrow(driverId);
    if (!d.online) {
      // A location from an offline driver does not put them online (explicit action needed).
      return { online: false, accepted: false };
    }
    await this.store.markOnline(driverId, d.city, pos, config.PRESENCE_TTL_SECONDS);
    await this.prisma.driverPresence.upsert({
      where: { driverId },
      create: { driverId, online: true, city: d.city, lat: pos.lat, lng: pos.lng, heading: pos.heading ?? null, speed: pos.speed ?? null, lastSeenAt: new Date() },
      update: { lat: pos.lat, lng: pos.lng, heading: pos.heading ?? null, speed: pos.speed ?? null, lastSeenAt: new Date(), online: true },
    });
    return { online: true, accepted: true };
  }

  private async setOfflineInDb(driverId: string, city: string, wasOnline: boolean, reason: string) {
    const now = new Date();
    const presence = await this.prisma.driverPresence.findUnique({ where: { driverId } });
    await this.prisma.$transaction(async (tx) => {
      await tx.driver.update({ where: { id: driverId }, data: { online: false } });
      await tx.driverPresence.upsert({
        where: { driverId },
        create: { driverId, online: false, city, wentOfflineAt: now },
        update: { online: false, wentOfflineAt: now },
      });
      if (wasOnline) {
        await this.outbox.add(
          tx,
          'supply.driver_offline',
          { driverId, at: now.toISOString(), position: presence?.lat != null && presence?.lng != null ? { lat: presence.lat, lng: presence.lng } : null },
          { aggregateId: driverId, aggregateType: 'driver' },
        );
      }
    });
    logger.info({ driverId, reason }, 'Driver offline');
  }

  /**
   * Presence sweep (old sweepStalePresence): drivers whose status key expired
   * (no heartbeat for 90 s) are removed from GEO and marked OFFLINE. Also fixes
   * database rows that say online when Redis has no live state.
   */
  async sweep(): Promise<{ wentOffline: string[] }> {
    const wentOffline: string[] = [];
    const cities = config.CITIES.split(',').map((c) => c.trim()).filter(Boolean);
    for (const city of cities) {
      const members = await this.store.members(city);
      const online = await this.store.onlineMap(members);
      for (const id of members) {
        if (!online.get(id)) {
          await this.store.markOffline(id, city);
          const d = await this.prisma.driver.findUnique({ where: { id }, select: { online: true } });
          if (d) await this.setOfflineInDb(id, city, d.online, 'HEARTBEAT_TIMEOUT');
          wentOffline.push(id);
        }
      }
    }
    const dbOnline = await this.prisma.driver.findMany({ where: { online: true }, select: { id: true, city: true } });
    const live = await this.store.onlineMap(dbOnline.map((d) => d.id));
    for (const d of dbOnline) {
      if (!live.get(d.id) && !wentOffline.includes(d.id)) {
        await this.store.markOffline(d.id, d.city);
        await this.setOfflineInDb(d.id, d.city, true, 'HEARTBEAT_TIMEOUT');
        wentOffline.push(d.id);
      }
    }
    return { wentOffline };
  }

  async isOnline(driverId: string): Promise<boolean> {
    return this.store.isOnline(driverId);
  }

  async onlineCount(): Promise<number> {
    let count = 0;
    for (const city of config.CITIES.split(',').map((c) => c.trim()).filter(Boolean)) {
      const members = await this.store.members(city);
      const live = await this.store.onlineMap(members);
      count += [...live.values()].filter(Boolean).length;
    }
    return count;
  }

  /** Old GET /drivers/nearby for the customer map: anonymous positions only. */
  async nearby(lat: number, lng: number, radiusKm: number, city = config.DEFAULT_CITY) {
    const found = await this.store.nearby(city, lat, lng, radiusKm, 50);
    const live = await this.store.onlineMap(found.map((f) => f.driverId));
    return found
      .filter((f) => live.get(f.driverId))
      .map((f) => ({ latitude: f.lat, longitude: f.lng, distanceKm: Number(f.distanceKm.toFixed(2)) }));
  }

  /** Dispatch map data (GET /internal/drivers/online). */
  async onlineDrivers(city?: string) {
    const cities = city ? [city] : config.CITIES.split(',').map((c) => c.trim()).filter(Boolean);
    const out: { driverId: string; lat: number; lng: number; heading: number | null; updatedAt: string | null; activeTripId: string | null }[] = [];
    for (const c of cities) {
      const members = await this.store.members(c);
      if (!members.length) continue;
      const live = await this.store.onlineMap(members);
      const ids = members.filter((m) => live.get(m));
      const drivers = await this.prisma.driver.findMany({ where: { id: { in: ids } }, select: { id: true, activeTripId: true } });
      const tripOf = new Map(drivers.map((d) => [d.id, d.activeTripId]));
      for (const id of ids) {
        const pos = await this.store.getPosition(id);
        if (!pos) continue;
        out.push({ driverId: id, lat: pos.lat, lng: pos.lng, heading: pos.heading ?? null, updatedAt: pos.at ?? null, activeTripId: tripOf.get(id) ?? null });
      }
    }
    return out;
  }

  lock(driverId: string, orderId: string, ttlSeconds = config.DRIVER_LOCK_TTL_SECONDS) {
    return this.store.lock(driverId, orderId, ttlSeconds);
  }

  unlock(driverId: string, orderId?: string) {
    return this.store.unlock(driverId, orderId);
  }

  onlineMap(ids: string[]) {
    return this.store.onlineMap(ids);
  }

  lockedMap(ids: string[]) {
    return this.store.lockedMap(ids);
  }

  /** Force offline without emitting from Redis (suspension). */
  async forceOffline(driverId: string, reason: string) {
    const d = await this.prisma.driver.findUnique({ where: { id: driverId }, select: { city: true, online: true } });
    if (!d) return;
    await this.store.markOffline(driverId, d.city);
    if (d.online) await this.setOfflineInDb(driverId, d.city, true, reason);
  }
}
