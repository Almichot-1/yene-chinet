import { Injectable, OnModuleInit } from '@nestjs/common';
import axios from 'axios';
import { AuthUser, isAdmin } from '@yc/auth-kit';
import { ApiError, LatLng } from '@yc/contracts';
import { RealtimeEvents } from '@yc/events';
import { config } from '../../config';
import { RealtimeClient } from '../../common/clients';
import { RedisService } from '../../common/redis.service';
import { PrismaService } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import { TimersService } from '../trip/timers.service';
import { TripService } from '../trip/trip.service';
import { POST_PICKUP_STATUSES, PRE_PICKUP_STATUSES, isActive, isPrePickup } from '../trip/trip-state.machine';
import { RouteResult, fallbackEtaMinutes, haversineRoute, hasTraversedLeg, isValidPoint, needsPickupWaypoint } from './route';

export interface LocationPoint {
  lat: number;
  lng: number;
  heading?: number | null;
  speedKmh?: number | null;
  accuracy?: number | null;
  recordedAt?: string;
}

export interface LiveLocation {
  tripId: string;
  driverId: string;
  lat: number;
  lng: number;
  heading: number | null;
  speedKmh: number | null;
  etaMinutes: number | null;
  at: string;
}

@Injectable()
export class TrackingService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly realtime: RealtimeClient,
    private readonly timers: TimersService,
    private readonly trips: TripService,
  ) {}

  onModuleInit(): void {
    this.timers.register('persist-locations', async (d: { tripId: string; points: LocationPoint[] }) => {
      await this.persist(d.tripId, d.points);
    });
    this.timers.register('cleanup-locations', async () => {
      await this.cleanup();
    });
  }

  /**
   * POST /trips/:id/location — batches every 15–30 s (design 5.9). Latest point goes to Redis and the
   * live map (order:{orderId}, dispatch); all points go to a queue for the DB write.
   */
  async addLocations(id: string, user: AuthUser, points: LocationPoint[]): Promise<LiveLocation> {
    let trip = await this.trips.getTrip(id);
    if (trip.driverId !== user.id) throw ApiError.forbidden('Only the assigned driver can send locations', 'NOT_ASSIGNED_DRIVER');
    if (!isActive(trip.status)) throw ApiError.unprocessable(`Trip is ${trip.status}`, 'INVALID_TRIP_STATE');
    const sorted = [...points].sort((a, b) => new Date(a.recordedAt ?? 0).getTime() - new Date(b.recordedAt ?? 0).getTime());
    const last = sorted[sorted.length - 1];
    // First movement starts the trip (trip.started).
    if (trip.status === 'ASSIGNED') trip = await this.trips.startFromLocation(trip, user);

    const target: LatLng = isPrePickup(trip.status) ? { lat: trip.pickupLat, lng: trip.pickupLng } : { lat: trip.dropoffLat, lng: trip.dropoffLng };
    const eta = await this.eta(id, { lat: last.lat, lng: last.lng }, target, trip.etaMinutes);
    const now = new Date();
    const live: LiveLocation = {
      tripId: id,
      driverId: trip.driverId,
      lat: last.lat,
      lng: last.lng,
      heading: last.heading ?? null,
      speedKmh: last.speedKmh ?? null,
      etaMinutes: eta,
      at: last.recordedAt ?? now.toISOString(),
    };
    await this.redis.set(`trip:${id}:loc`, JSON.stringify(live), 3600);
    await this.prisma.trip.update({ where: { id }, data: { lastLat: last.lat, lastLng: last.lng, lastLocationAt: now, etaMinutes: eta } });
    await this.timers.add({ name: 'persist-locations', data: { tripId: id, points: sorted } });

    this.realtime.emit(this.realtime.tripRooms(trip), RealtimeEvents.TRIP_LOCATION, {
      tripId: id,
      lat: live.lat,
      lng: live.lng,
      heading: live.heading,
      speedKmh: live.speedKmh,
      etaMinutes: live.etaMinutes,
    });
    return live;
  }

  async persist(tripId: string, points: LocationPoint[]): Promise<number> {
    if (!points?.length) return 0;
    const res = await this.prisma.tripLocation.createMany({
      data: points.map((p) => ({
        tripId,
        lat: p.lat,
        lng: p.lng,
        heading: p.heading ?? null,
        speedKmh: p.speedKmh ?? null,
        accuracy: p.accuracy ?? null,
        recordedAt: p.recordedAt ? new Date(p.recordedAt) : new Date(),
      })),
    });
    return res.count;
  }

  /** Raw points are deleted after 90 days (design 5.9). */
  async cleanup(): Promise<number> {
    const cutoff = new Date(Date.now() - config.LOCATION_RETENTION_DAYS * 86_400_000);
    const res = await this.prisma.tripLocation.deleteMany({ where: { recordedAt: { lt: cutoff } } });
    if (res.count) logger.info({ deleted: res.count }, 'Old trip locations removed');
    return res.count;
  }

  /** ETA from OSRM at most once per ETA_REFRESH_SECONDS per trip, haversine fallback (design 5.9). */
  async eta(tripId: string, from: LatLng, to: LatLng, previous: number | null): Promise<number> {
    const mayCompute = await this.redis.claim(`trip:${tripId}:eta-lock`, config.ETA_REFRESH_SECONDS);
    if (!mayCompute && previous != null) return previous;
    const osrm = await this.osrm(from, to, null, false);
    const minutes = osrm ? Math.max(1, osrm.durationMin) : fallbackEtaMinutes(from, to, config.FALLBACK_SPEED_KMH);
    return minutes;
  }

  /** GET /trips/:id/location — latest point (Redis, then DB, then the driver's presence key from Supply). */
  async getLocation(id: string, user: AuthUser) {
    const trip = await this.trips.getTrip(id);
    if (!this.trips.canView(trip, user)) throw ApiError.forbidden('You are not part of this trip');
    const cached = await this.redis.get(`trip:${id}:loc`);
    if (cached) {
      const c = JSON.parse(cached) as LiveLocation;
      return { ...c, latitude: c.lat, longitude: c.lng, timestamp: c.at, source: 'trip' };
    }
    if (trip.lastLat != null && trip.lastLng != null) {
      return { tripId: id, driverId: trip.driverId, lat: trip.lastLat, lng: trip.lastLng, latitude: trip.lastLat, longitude: trip.lastLng, etaMinutes: trip.etaMinutes, at: trip.lastLocationAt?.toISOString() ?? null, timestamp: trip.lastLocationAt?.toISOString() ?? null, heading: null, speedKmh: null, source: 'trip' };
    }
    const presence = await this.redis.get(`driver:${trip.driverId}:loc`);
    if (presence) {
      const p = JSON.parse(presence);
      return { tripId: id, driverId: trip.driverId, lat: p.lat, lng: p.lng, latitude: p.lat, longitude: p.lng, heading: p.heading ?? null, speedKmh: p.speed ?? null, etaMinutes: null, at: p.at ?? null, timestamp: p.at ?? null, source: 'presence' };
    }
    throw ApiError.notFound('Driver location not available', 'LOCATION_NOT_AVAILABLE');
  }

  /** Old GET /trips/:id/route — OSRM polyline, haversine fallback, traversed leg after pickup. */
  async getRoute(id: string, user: AuthUser, originLat?: number, originLng?: number) {
    const trip = await this.trips.getTrip(id);
    if (!this.trips.canView(trip, user) && !isAdmin(user)) throw ApiError.forbidden('You are not part of this trip');
    const pickup: LatLng = { lat: trip.pickupLat, lng: trip.pickupLng };
    const destination: LatLng = { lat: trip.dropoffLat, lng: trip.dropoffLng };
    const hasOrigin = originLat != null && originLng != null && Number.isFinite(originLat) && Number.isFinite(originLng);
    const origin: LatLng = hasOrigin ? { lat: originLat!, lng: originLng! } : pickup;
    if (!isValidPoint(origin)) throw ApiError.badRequest('Origin coordinates not available');
    if (!isValidPoint(destination)) throw ApiError.badRequest('Destination coordinates not available');

    const prePickup = (PRE_PICKUP_STATUSES as string[]).includes(trip.status);
    const via = needsPickupWaypoint(prePickup, hasOrigin ? origin : null, pickup) ? pickup : null;
    const main = (await this.osrm(origin, destination, via, true)) ?? haversineRoute(origin, destination, via);

    let traversed: { traversedPolyline: [number, number][]; traversedSource: string } | Record<string, never> = {};
    if (hasTraversedLeg((POST_PICKUP_STATUSES as string[]).includes(trip.status), hasOrigin ? origin : null, pickup)) {
      const leg = await this.osrm(pickup, origin, null, true);
      traversed = leg
        ? { traversedPolyline: leg.polyline, traversedSource: 'osrm_driving' }
        : { traversedPolyline: [[pickup.lat, pickup.lng], [origin.lat, origin.lng]], traversedSource: 'haversine_fallback' };
    }
    void this.prisma.routeSnapshot
      .create({ data: { tripId: id, kind: 'PLANNED', source: main.source, distanceKm: main.distanceKm, durationMin: main.durationMin, polyline: main.polyline as any } })
      .catch(() => undefined);
    return { polyline: main.polyline, distanceKm: main.distanceKm, durationMin: main.durationMin, source: main.source, ...traversed };
  }

  /** OSRM `route/v1/driving`. Returns null on any failure (design 5.7/6.1: degrade to estimate). */
  async osrm(from: LatLng, to: LatLng, via: LatLng | null, withGeometry: boolean): Promise<RouteResult | null> {
    if (!config.OSRM_BASE_URL) return null;
    const coords = [from, ...(via ? [via] : []), to].map((p) => `${p.lng},${p.lat}`).join(';');
    try {
      const { data } = await axios.get(`${config.OSRM_BASE_URL.replace(/\/$/, '')}/route/v1/driving/${coords}`, {
        params: withGeometry ? { geometries: 'geojson', overview: 'full' } : { overview: 'false' },
        headers: { 'User-Agent': 'YeneChinet/1.0' },
        timeout: config.OSRM_TIMEOUT_MS,
      });
      const r = (data as any)?.routes?.[0];
      if (!r) return null;
      const coordsOut: number[][] = r.geometry?.coordinates ?? [];
      if (withGeometry && !coordsOut.length) return null;
      return {
        polyline: coordsOut.map((c) => [c[1], c[0]] as [number, number]),
        distanceKm: Math.round((r.distance ?? 0) / 10) / 100,
        durationMin: Math.round((r.duration ?? 0) / 60),
        source: 'osrm_driving',
      };
    } catch (err: any) {
      logger.debug({ err: err?.message }, 'OSRM call failed');
      return null;
    }
  }
}
