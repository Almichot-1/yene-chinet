import { randomUUID } from 'crypto';
import { haversineKm } from '@yc/contracts';
import { createLogger } from '@yc/observability';
import { MatchingEngine } from '../../src/modules/matching/engine';
import { DEFAULT_MATCH_CONFIG, MatchConfig } from '../../src/modules/matching/match-config';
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
} from '../../src/modules/matching/repository';
import type {
  AcceptLockPort,
  EligibilityFilter,
  EligibleDriver,
  FairnessPort,
  GeoCandidate,
  GeoPoint,
  GeoPort,
  NotifyPort,
  OrderPort,
  OrderSnapshot,
  RealtimePort,
  SchedulerPort,
  SupplyPort,
  TravelTimePort,
} from '../../src/infra/ports';

/**
 * In-memory repository with the same atomicity as the Prisma version:
 * every method does its state change without awaiting in between, so in
 * single-threaded JS each call is one atomic unit (like one DB transaction).
 * The "one ACCEPTED offer per order" rule is enforced like the partial unique index.
 */
const cp = <T extends object | null>(v: T): T => (v ? ({ ...(v as any) } as T) : v);

export class MemoryRepo implements MatchingRepository {
  runs: RunRecord[] = [];
  offers: OfferRecord[] = [];
  attempts: AttemptRecord[] = [];
  events: { type: string; payload: any }[] = [];
  scores = new Map<string, DriverScoreRecord>();
  configs: ConfigVersion[] = [];

  constructor(private cfg: MatchConfig = DEFAULT_MATCH_CONFIG) {}

  async getConfig() {
    return this.configs[this.configs.length - 1] ?? { version: 0, config: this.cfg, updatedBy: null, reason: null, createdAt: null };
  }
  async saveConfig(config: MatchConfig, updatedBy: string, reason: string) {
    const v = { version: this.configs.length + 1, config, updatedBy, reason, createdAt: new Date() };
    this.configs.push(v);
    return v;
  }
  async configHistory() {
    return [...this.configs].reverse();
  }

  async createRun(input: CreateRunInput): Promise<RunRecord> {
    const running = this.runs.find((r) => r.orderId === input.orderId && r.status === 'RUNNING');
    if (running) return cp(running);
    const now = new Date();
    const run: RunRecord = {
      id: randomUUID(), status: 'RUNNING', batch: 0, assignedDriverId: null, assignedOfferId: null, failureReason: null,
      startedAt: now, finishedAt: null, createdAt: new Date(now.getTime() + this.runs.length), ...input,
    };
    this.runs.push(run);
    return cp(run);
  }
  async getRun(id: string) {
    return cp(this.runs.find((r) => r.id === id) ?? null);
  }
  async findRunningRun(orderId: string) {
    return cp(this.runs.find((r) => r.orderId === orderId && r.status === 'RUNNING') ?? null);
  }
  async latestRun(orderId: string) {
    return cp([...this.runs].filter((r) => r.orderId === orderId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null);
  }
  async listRunsWithDetails(orderId: string) {
    return this.runs.filter((r) => r.orderId === orderId).map((r) => ({
      ...r,
      offers: this.offers.filter((o) => o.runId === r.id),
      attempts: this.attempts.filter((a) => a.runId === r.id),
    }));
  }
  async runningRunsInCity(city: string, limit: number) {
    return this.runs.filter((r) => r.status === 'RUNNING' && (r.pickupCity ?? '').toLowerCase() === city.toLowerCase()).slice(0, limit);
  }
  async claimNextBatch(runId: string, fromBatch: number) {
    const run = this.runs.find((r) => r.id === runId);
    if (!run || run.status !== 'RUNNING' || run.batch !== fromBatch) return false;
    if (this.offers.some((o) => o.runId === runId && o.status === 'PENDING')) return false;
    run.batch = fromBatch + 1;
    return true;
  }
  async insertBatch(run: RunRecord, batch: number, attempts: AttemptInput[], offers: NewOffer[]) {
    for (const a of attempts) this.attempts.push({ id: randomUUID(), runId: run.id, orderId: run.orderId, batch, createdAt: new Date(), ...a });
    const created: OfferRecord[] = [];
    for (const o of offers) {
      if (this.offers.some((x) => x.runId === run.id && x.driverId === o.driverId)) throw Object.assign(new Error('unique'), { code: 'P2002' });
      const now = new Date();
      const rec: OfferRecord = { id: randomUUID(), orderId: run.orderId, runId: run.id, batch, status: 'PENDING', currency: 'ETB', respondedAt: null, rejectReason: null, cancelReason: null, createdAt: now, updatedAt: now, ...o };
      this.offers.push(rec);
      created.push(rec);
      this.events.push({ type: 'matching.offer_created', payload: { offerId: rec.id, orderId: run.orderId, driverId: rec.driverId } });
      this.bump(rec.driverId, 'offersReceived');
    }
    return created;
  }
  async offeredDriverIds(runId: string) {
    return new Set(this.offers.filter((o) => o.runId === runId).map((o) => o.driverId));
  }
  async pendingCount(runId: string) {
    return this.offers.filter((o) => o.runId === runId && o.status === 'PENDING').length;
  }
  async exhaustRun(runId: string, reason: string) {
    const run = this.runs.find((r) => r.id === runId);
    if (!run || run.status !== 'RUNNING') return false;
    run.status = 'EXHAUSTED';
    run.failureReason = reason;
    run.finishedAt = new Date();
    this.events.push({ type: 'matching.offer_exhausted', payload: { orderId: run.orderId, attempts: run.batch } });
    return true;
  }
  async acceptOffer(offerId: string, driverId: string, now: Date): Promise<AcceptOutcome> {
    const offer = this.offers.find((o) => o.id === offerId);
    if (!offer) return { kind: 'NOT_FOUND' };
    if (offer.driverId !== driverId) return { kind: 'FORBIDDEN' };
    if (offer.status === 'ACCEPTED') return { kind: 'IDEMPOTENT', offer };
    if (offer.status === 'CANCELLED' && offer.cancelReason === 'TAKEN') return { kind: 'TAKEN' };
    if (offer.status !== 'PENDING') return { kind: 'NOT_ACTIVE', status: offer.status };
    if (offer.expiresAt <= now) return { kind: 'EXPIRED' };
    // partial unique index: one ACCEPTED offer per order
    if (this.offers.some((o) => o.orderId === offer.orderId && o.status === 'ACCEPTED')) return { kind: 'TAKEN' };
    const run = this.runs.find((r) => r.id === offer.runId)!;
    if (run.status !== 'RUNNING') return { kind: 'TAKEN' };
    offer.status = 'ACCEPTED';
    offer.respondedAt = now;
    run.status = 'ASSIGNED';
    run.assignedDriverId = driverId;
    run.assignedOfferId = offerId;
    const cancelled = this.offers.filter((o) => o.orderId === offer.orderId && o.status === 'PENDING');
    for (const o of cancelled) {
      o.status = 'CANCELLED';
      o.cancelReason = 'TAKEN';
    }
    this.bump(driverId, 'offersAccepted');
    this.events.push({ type: 'matching.offer_accepted', payload: { offerId, orderId: offer.orderId, driverId } });
    return { kind: 'ACCEPTED', offer: cp(offer), cancelled: cancelled.map(cp), run: cp(run) };
  }
  async rejectOffer(offerId: string, driverId: string, reason: string | null, now: Date): Promise<RejectOutcome> {
    const offer = this.offers.find((o) => o.id === offerId);
    if (!offer) return { kind: 'NOT_FOUND' };
    if (offer.driverId !== driverId) return { kind: 'FORBIDDEN' };
    if (offer.status !== 'PENDING') return { kind: 'NOT_ACTIVE', status: offer.status };
    offer.status = 'REJECTED';
    offer.rejectReason = reason;
    offer.respondedAt = now;
    this.bump(driverId, 'offersRejected');
    this.events.push({ type: 'matching.offer_rejected', payload: { offerId, orderId: offer.orderId, driverId } });
    return { kind: 'REJECTED', offer, pendingLeft: this.offers.filter((o) => o.runId === offer.runId && o.status === 'PENDING').length };
  }
  async expireDue(runId: string, now: Date) {
    const due = this.offers.filter((o) => o.runId === runId && o.status === 'PENDING' && o.expiresAt <= now);
    for (const o of due) {
      o.status = 'EXPIRED';
      this.bump(o.driverId, 'offersExpired');
    }
    return due;
  }
  async runsWithOverdueOffers(now: Date) {
    return [...new Set(this.offers.filter((o) => o.status === 'PENDING' && o.expiresAt < now).map((o) => o.runId))];
  }
  async cancelOrder(orderId: string, reason: string) {
    for (const r of this.runs) if (r.orderId === orderId && r.status === 'RUNNING') r.status = 'CANCELLED';
    const pending = this.offers.filter((o) => o.orderId === orderId && o.status === 'PENDING');
    for (const o of pending) {
      o.status = 'CANCELLED';
      o.cancelReason = reason;
    }
    return pending;
  }
  async getOffer(id: string) {
    return cp(this.offers.find((o) => o.id === id) ?? null);
  }
  async activeDriverOffers(driverId: string, now: Date) {
    return this.offers.filter((o) => o.driverId === driverId && o.status === 'PENDING' && o.expiresAt > now);
  }
  async listDriverOffers(driverId: string, statuses: string[] | null, skip: number, take: number) {
    const all = this.offers.filter((o) => o.driverId === driverId && (!statuses || statuses.includes(o.status)));
    return { items: all.slice(skip, skip + take), total: all.length };
  }
  async runsByIds(ids: string[]) {
    return new Map(this.runs.filter((r) => ids.includes(r.id)).map((r) => [r.id, r]));
  }
  async getScores(ids: string[]) {
    return new Map([...this.scores].filter(([k]) => ids.includes(k)));
  }
  private ensure(id: string): DriverScoreRecord {
    let s = this.scores.get(id);
    if (!s) {
      s = { driverId: id, ratingAvg: 0, ratingCount: 0, completedTrips: 0, cancelledTrips: 0, offersReceived: 0, offersAccepted: 0, offersRejected: 0, offersExpired: 0, lastTripEndedAt: null, cancelledRecently: false };
      this.scores.set(id, s);
    }
    return s;
  }
  private bump(id: string, counter: ScoreCounter) {
    (this.ensure(id) as any)[counter] += 1;
  }
  async incrementScore(id: string, counter: ScoreCounter, extra: any = {}) {
    this.bump(id, counter);
    Object.assign(this.ensure(id), extra);
  }
  async setRating(id: string, avg: number, count: number) {
    Object.assign(this.ensure(id), { ratingAvg: avg, ratingCount: count });
  }
  async addRating(id: string, rating: number) {
    const s = this.ensure(id);
    s.ratingAvg = (s.ratingAvg * s.ratingCount + rating) / (s.ratingCount + 1);
    s.ratingCount += 1;
  }
  async clearCancelledRecently() {
    let n = 0;
    for (const s of this.scores.values()) if (s.cancelledRecently) { s.cancelledRecently = false; n += 1; }
    return n;
  }
}

/** Drivers placed on a map; online = heartbeat key present. */
export class FakeGeo implements GeoPort {
  drivers = new Map<string, { lat: number; lng: number; online: boolean }>();
  searches: number[] = [];
  add(id: string, lat: number, lng: number, online = true) {
    this.drivers.set(id, { lat, lng, online });
  }
  async search(_city: string, p: GeoPoint, radiusKm: number, limit: number): Promise<GeoCandidate[]> {
    this.searches.push(radiusKm);
    return [...this.drivers]
      .map(([driverId, d]) => ({ driverId, distanceKm: haversineKm(p, d), lat: d.lat, lng: d.lng }))
      .filter((c) => c.distanceKm <= radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, limit);
  }
  async onlineAmong(ids: string[]) {
    return new Set(ids.filter((id) => this.drivers.get(id)?.online));
  }
  async onlineCount() {
    return [...this.drivers.values()].filter((d) => d.online).length;
  }
}

export class FakeSupply implements SupplyPort {
  profiles = new Map<string, EligibleDriver>();
  ineligible = new Set<string>();
  locks = new Map<string, string>();
  eligibleCalls: string[][] = [];
  setDriver(id: string, extra: Partial<EligibleDriver> = {}) {
    this.profiles.set(id, { driverId: id, fullName: `Driver ${id}`, ratingAvg: 4, ratingCount: 10, completedTrips: 20, activeVehicle: { id: `veh-${id}`, vehicleType: 'MINI_TRUCK', vehicleCategoryCode: 'MINI_TRUCK', capacityKg: 2000, capacityM3: 10 }, ...extra });
  }
  async eligible(ids: string[], _f: EligibilityFilter) {
    this.eligibleCalls.push(ids);
    return ids.filter((id) => this.profiles.has(id) && !this.ineligible.has(id) && !this.locks.has(id)).map((id) => this.profiles.get(id)!);
  }
  async lock(id: string, orderId: string) {
    if (this.locks.has(id) && this.locks.get(id) !== orderId) return false;
    this.locks.set(id, orderId);
    return true;
  }
  async unlock(id: string) {
    this.locks.delete(id);
  }
}

export class FakeOrders implements OrderPort {
  orders = new Map<string, OrderSnapshot>();
  async getOrder(id: string) {
    return this.orders.get(id) ?? null;
  }
}

export class FakeRealtime implements RealtimePort {
  sent: { rooms: string[]; event: string; payload: any }[] = [];
  async emit(rooms: string[], event: string, payload: unknown) {
    this.sent.push({ rooms, event, payload });
  }
}

export class FakeNotify implements NotifyPort {
  sent: any[] = [];
  async notify(userId: string, templateKey: string, data: Record<string, unknown>) {
    this.sent.push({ userId, templateKey, data });
  }
}

export class FakeFairness implements FairnessPort {
  limited = new Set<string>();
  cooldown = new Set<string>();
  accepted: string[] = [];
  async isRateLimited(id: string) {
    return this.limited.has(id);
  }
  async inCooldown(id: string) {
    return this.cooldown.has(id);
  }
  async recordAccepted(id: string) {
    this.accepted.push(id);
  }
  async recordRejection() {}
  async recordTimeout() {}
}

export class FakeLock implements AcceptLockPort {
  held = new Map<string, string>();
  async acquire(orderId: string) {
    if (this.held.has(orderId)) return null;
    const t = randomUUID();
    this.held.set(orderId, t);
    return t;
  }
  async release(orderId: string, token: string) {
    if (this.held.get(orderId) === token) this.held.delete(orderId);
  }
}

export class FakeTravel implements TravelTimePort {
  async estimate(from: GeoPoint, to: GeoPoint) {
    const km = haversineKm(from, to);
    return { durationSeconds: Math.round(km * 120), distanceMeters: Math.round(km * 1000), source: 'fake' };
  }
}

export class FakeScheduler implements SchedulerPort {
  timeouts: { runId: string; batch: number; delayMs: number }[] = [];
  nexts: { runId: string; delayMs: number }[] = [];
  async scheduleBatchTimeout(runId: string, batch: number, delayMs: number) {
    this.timeouts.push({ runId, batch, delayMs });
  }
  async scheduleNextBatch(runId: string, delayMs: number) {
    this.nexts.push({ runId, delayMs });
  }
}

export const PICKUP = { lat: 9.0108, lng: 38.7613 }; // Addis Ababa

/** ~1 km per 0.009 degrees latitude. */
export const north = (km: number) => ({ lat: PICKUP.lat + km * 0.009, lng: PICKUP.lng });

export function makeWorld(cfg: Partial<MatchConfig> = {}) {
  const clock = { t: new Date('2027-03-10T09:00:00.000Z').getTime() };
  const repo = new MemoryRepo({ ...DEFAULT_MATCH_CONFIG, ...cfg });
  const geo = new FakeGeo();
  const supply = new FakeSupply();
  const orders = new FakeOrders();
  const realtime = new FakeRealtime();
  const notify = new FakeNotify();
  const fairness = new FakeFairness();
  const acceptLock = new FakeLock();
  const scheduler = new FakeScheduler();
  const engine = new MatchingEngine({
    repo, geo, supply, orders, realtime, notify, fairness, acceptLock,
    travelTime: new FakeTravel(), scheduler, emptyBatchRetryMs: 20_000,
    logger: createLogger({ service: 'test', level: 'silent' }),
    now: () => new Date(clock.t),
  });
  const advance = (ms: number) => {
    clock.t += ms;
  };
  return { repo, geo, supply, orders, realtime, notify, fairness, acceptLock, scheduler, engine, clock, advance };
}

export function orderSnapshot(id: string, customerId: string, extra: Partial<OrderSnapshot> = {}): OrderSnapshot {
  return {
    id,
    customerId,
    status: 'SEARCHING',
    pickup: { ...PICKUP, label: 'Merkato', addressLine1: 'Merkato St', city: 'Addis Ababa' },
    dropoff: { lat: 8.98, lng: 38.79, label: 'Bole', addressLine1: 'Bole Rd', city: 'Addis Ababa' },
    cargoType: 'Cement',
    weightKg: 1500,
    volumeM3: 3,
    vehicleCategoryCode: 'MINI_TRUCK',
    quote: { subtotalSantim: 1_000_000, vatSantim: 150_000, platformFeeSantim: 50_000, totalSantim: 1_200_000, currency: 'ETB' },
    ...extra,
  };
}

export const request = (orderId: string, customerId: string, extra: Record<string, unknown> = {}) => ({
  orderId,
  customerId,
  pickup: { ...PICKUP },
  dropoff: { lat: 8.98, lng: 38.79 },
  vehicleCategory: 'MINI_TRUCK',
  weightKg: 1500,
  volumeM3: 3,
  totalSantim: 1_200_000,
  ...extra,
});
