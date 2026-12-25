/**
 * Ports used by the matching engine. Production adapters live in ./adapters;
 * unit tests use in-memory fakes. This keeps the engine free of HTTP/Redis details.
 */

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface OrderPlace extends GeoPoint {
  label?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
}

/** Subset of order-service GET /internal/orders/:id (CONVENTIONS §7). */
export interface OrderSnapshot {
  id: string;
  requestNo?: string | null;
  customerId: string;
  status: string;
  scheduleType?: string | null;
  pickupSchedule?: string | null;
  pickup: OrderPlace;
  dropoff: OrderPlace;
  cargoType?: string | null;
  cargoDescription?: string | null;
  weightKg?: number | null;
  volumeM3?: number | null;
  vehicleCategoryCode?: string | null;
  distanceKm?: number | null;
  quote?: { subtotalSantim?: number; vatSantim?: number; platformFeeSantim?: number; totalSantim?: number; currency?: string } | null;
  driverId?: string | null;
  tripId?: string | null;
}

/** supply-service GET /internal/drivers/eligible item (CONVENTIONS §7). */
export interface EligibleDriver {
  driverId: string;
  userId?: string;
  fullName?: string | null;
  ratingAvg?: number | null;
  ratingCount?: number | null;
  completedTrips?: number | null;
  cancelledTrips?: number | null;
  acceptanceRate?: number | null;
  lastTripEndedAt?: string | null;
  idleSince?: string | null;
  activeVehicle?: {
    id: string;
    plateNumber?: string | null;
    vehicleType?: string | null;
    vehicleCategoryCode?: string | null;
    capacityKg?: number | null;
    capacityM3?: number | null;
    brand?: string | null;
    model?: string | null;
    year?: number | null;
  } | null;
}

export interface EligibilityFilter {
  vehicleCategory?: string | null;
  weightKg?: number | null;
  volumeM3?: number | null;
}

export interface SupplyPort {
  eligible(driverIds: string[], filter: EligibilityFilter): Promise<EligibleDriver[]>;
  lock(driverId: string, orderId: string, ttlSeconds: number): Promise<boolean>;
  unlock(driverId: string): Promise<void>;
}

export interface OrderPort {
  getOrder(orderId: string): Promise<OrderSnapshot | null>;
}

export interface RealtimePort {
  emit(rooms: string[], event: string, payload: unknown): Promise<void>;
}

export interface NotifyPort {
  notify(userId: string, templateKey: string, data: Record<string, unknown>): Promise<void>;
}

export interface GeoCandidate {
  driverId: string;
  distanceKm: number;
  lat?: number;
  lng?: number;
}

export interface GeoPort {
  /** GEOSEARCH on `drivers:online:<city>`, nearest first. */
  search(city: string, point: GeoPoint, radiusKm: number, limit: number): Promise<GeoCandidate[]>;
  /** Drivers whose `driver:{id}:status` key still exists (heartbeat within 90 s). */
  onlineAmong(driverIds: string[]): Promise<Set<string>>;
  onlineCount(city: string): Promise<number>;
}

export interface FairnessPort {
  isRateLimited(driverId: string, maxHourlyJobs: number): Promise<boolean>;
  inCooldown(driverId: string): Promise<boolean>;
  recordAccepted(driverId: string, cooldownMinutes: number): Promise<void>;
  recordRejection(driverId: string): Promise<void>;
  recordTimeout(driverId: string): Promise<void>;
}

/** Short Redis lock around offer acceptance (plus the DB unique index). */
export interface AcceptLockPort {
  acquire(orderId: string, ttlMs: number): Promise<string | null>;
  release(orderId: string, token: string): Promise<void>;
}

export interface TravelTimePort {
  estimate(from: GeoPoint, to: GeoPoint): Promise<{ durationSeconds: number; distanceMeters: number; source: string }>;
}

export interface SchedulerPort {
  /** Expire the batch's pending offers and move on (runs at expiresAt). */
  scheduleBatchTimeout(runId: string, batch: number, delayMs: number): Promise<void>;
  /** Run the next batch after a delay (0 = now). */
  scheduleNextBatch(runId: string, delayMs: number): Promise<void>;
}

export const SUPPLY_PORT = Symbol('SUPPLY_PORT');
export const ORDER_PORT = Symbol('ORDER_PORT');
export const REALTIME_PORT = Symbol('REALTIME_PORT');
export const NOTIFY_PORT = Symbol('NOTIFY_PORT');
export const GEO_PORT = Symbol('GEO_PORT');
export const FAIRNESS_PORT = Symbol('FAIRNESS_PORT');
export const ACCEPT_LOCK_PORT = Symbol('ACCEPT_LOCK_PORT');
export const TRAVEL_TIME_PORT = Symbol('TRAVEL_TIME_PORT');
export const SCHEDULER_PORT = Symbol('SCHEDULER_PORT');
export const MATCHING_REPOSITORY = Symbol('MATCHING_REPOSITORY');
export const REDIS = Symbol('REDIS');
