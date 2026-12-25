import { ApiError, OrderStatus, haversineKm } from '@yc/contracts';
import type { EventPayloads } from '@yc/events';
import { RealtimeEvents, Rooms } from '@yc/events';
import { createLogger, Logger } from '@yc/observability';
import type {
  AcceptLockPort,
  EligibleDriver,
  FairnessPort,
  GeoCandidate,
  GeoPort,
  NotifyPort,
  OrderPort,
  OrderSnapshot,
  RealtimePort,
  SchedulerPort,
  SupplyPort,
  TravelTimePort,
} from '../../infra/ports';
import { MatchConfig } from './match-config';
import { toOfferView } from './offer-view';
import type { AttemptInput, MatchingRepository, NewOffer, OfferRecord, RunRecord } from './repository';
import { rankDrivers, scoreDriver, ScoreResult } from './scoring';

export interface EngineDeps {
  repo: MatchingRepository;
  geo: GeoPort;
  supply: SupplyPort;
  orders: OrderPort;
  realtime: RealtimePort;
  notify: NotifyPort;
  fairness: FairnessPort;
  acceptLock: AcceptLockPort;
  travelTime: TravelTimePort;
  scheduler: SchedulerPort;
  emptyBatchRetryMs: number;
  logger?: Logger;
  now?: () => Date;
  /** Surge flag for offer payloads (optional). */
  isSurge?: (city: string) => Promise<boolean>;
}

export interface Actor {
  id: string;
  role: string;
}

const isAdmin = (a?: Actor | null) => !!a && (a.role === 'ADMIN' || a.role === 'SUPER_ADMIN');

interface Candidate extends GeoCandidate {
  driver: EligibleDriver;
  result: ScoreResult;
  radiusKm: number;
}

/**
 * Matching engine (design 5.8 steps 1–9 and 6.7). Ported from the old
 * driver-matching-engine (matcher, hard-filter, scoring, lock-manager, matching.service),
 * now reading presence from Redis GEO and eligibility from supply-service.
 */
export class MatchingEngine {
  private readonly log: Logger;
  private readonly now: () => Date;

  constructor(private readonly d: EngineDeps) {
    this.log = d.logger ?? createLogger({ service: 'matching-service', module: 'engine' });
    this.now = d.now ?? (() => new Date());
  }

  // ================================================================= start

  /** order.matching_requested (also re-sent after NO_DRIVER retry or a driver cancel). Idempotent per order. */
  async startFromRequest(p: EventPayloads['order.matching_requested']): Promise<RunRecord> {
    const existing = await this.d.repo.findRunningRun(p.orderId);
    if (existing) return existing;

    let snapshot: OrderSnapshot | null = null;
    try {
      snapshot = await this.d.orders.getOrder(p.orderId);
    } catch (err: any) {
      this.log.warn({ orderId: p.orderId, err: err?.message }, 'Order snapshot unavailable; matching with event data');
    }
    const cfg = (await this.d.repo.getConfig()).config;
    const pickup = snapshot?.pickup ?? { ...p.pickup };
    const dropoff = snapshot?.dropoff ?? (p.dropoff ? { ...p.dropoff } : null);
    const price = snapshot?.quote?.subtotalSantim ?? snapshot?.quote?.totalSantim ?? p.totalSantim ?? null;
    const preferred = p.preferredDriverId ?? null;

    const run = await this.d.repo.createRun({
      orderId: p.orderId,
      customerId: snapshot?.customerId ?? p.customerId ?? null,
      source: preferred ? 'PREFERRED_DRIVER' : 'AUTO',
      maxBatches: cfg.maxBatches,
      pickupLat: pickup.lat,
      pickupLng: pickup.lng,
      dropoffLat: dropoff?.lat ?? null,
      dropoffLng: dropoff?.lng ?? null,
      pickupCity: (snapshot?.pickup?.city ?? null) as string | null,
      vehicleCategory: snapshot?.vehicleCategoryCode ?? p.vehicleCategory ?? null,
      weightKg: snapshot?.weightKg ?? p.weightKg ?? null,
      volumeM3: snapshot?.volumeM3 ?? p.volumeM3 ?? null,
      priceSantim: price,
      preferredDriverId: preferred,
      preferredDate: p.preferredDate ? new Date(p.preferredDate) : null,
      orderSnapshot: snapshot ? this.compactSnapshot(snapshot) : { id: p.orderId, pickup, dropoff },
    });
    await this.runBatch(run.id);
    return (await this.d.repo.getRun(run.id)) ?? run;
  }

  private compactSnapshot(s: OrderSnapshot) {
    return {
      id: s.id,
      requestNo: s.requestNo ?? null,
      pickup: s.pickup,
      dropoff: s.dropoff,
      cargoType: s.cargoType ?? null,
      cargoDescription: s.cargoDescription ?? null,
      weightKg: s.weightKg ?? null,
      volumeM3: s.volumeM3 ?? null,
      vehicleCategoryCode: s.vehicleCategoryCode ?? null,
      distanceKm: s.distanceKm ?? null,
      scheduleType: s.scheduleType ?? null,
      pickupSchedule: s.pickupSchedule ?? null,
    };
  }

  // ================================================================= batches

  /**
   * Sends the next batch of offers, or exhausts the run after `maxBatches`.
   * Safe to call concurrently: the batch is claimed with a compare-and-set.
   */
  async runBatch(runId: string): Promise<OfferRecord[]> {
    const run = await this.d.repo.getRun(runId);
    if (!run || run.status !== 'RUNNING') return [];
    // A customer-chosen run waits for the customer to pick another driver (old flow).
    if (run.source === 'CUSTOMER_SELECTED' && run.batch > 0) return [];

    if (run.batch >= run.maxBatches) {
      if ((await this.d.repo.pendingCount(run.id)) === 0) await this.exhaust(run, 'NO_DRIVER_AFTER_MAX_BATCHES');
      return [];
    }
    if (!(await this.d.repo.claimNextBatch(run.id, run.batch))) return [];
    const batch = run.batch + 1;
    const cfg = (await this.d.repo.getConfig()).config;

    const { attempts, selected } = await this.selectCandidates(run, batch, cfg);
    const offers = await this.lockAndBuildOffers(run, selected, attempts, cfg);
    const created = await this.d.repo.insertBatch(run, batch, attempts, offers);

    if (created.length === 0) {
      if (batch >= run.maxBatches) await this.exhaust(run, 'NO_ELIGIBLE_DRIVERS');
      else await this.d.scheduler.scheduleNextBatch(run.id, this.d.emptyBatchRetryMs);
      this.log.info({ orderId: run.orderId, batch }, 'Batch found no drivers');
      return [];
    }

    await this.pushOffers(run, created, cfg);
    const latest = Math.max(...created.map((o) => o.expiresAt.getTime()));
    await this.d.scheduler.scheduleBatchTimeout(run.id, batch, Math.max(0, latest - this.now().getTime()) + 500);
    this.log.info({ orderId: run.orderId, batch, offers: created.length }, 'Offers sent');
    return created;
  }

  /** GEOSEARCH 5 -> 10 -> 20 km (config), filter offline / already offered / rate-limited / not eligible. */
  private async selectCandidates(run: RunRecord, batch: number, cfg: MatchConfig): Promise<{ attempts: AttemptInput[]; selected: Candidate[] }> {
    const attempts: AttemptInput[] = [];
    const already = await this.d.repo.offeredDriverIds(run.id);
    const seen = new Set<string>();
    const point = { lat: run.pickupLat, lng: run.pickupLng };
    const filter = { vehicleCategory: run.vehicleCategory, weightKg: run.weightKg, volumeM3: run.volumeM3 };

    // Preferred driver (fleet assignment / old preferred drivers): first batch goes to that driver only.
    if (batch === 1 && run.preferredDriverId && !already.has(run.preferredDriverId)) {
      const id = run.preferredDriverId;
      const online = await this.d.geo.onlineAmong([id]);
      const eligible = online.has(id) ? await this.d.supply.eligible([id], filter) : [];
      if (eligible.length) {
        const radius = cfg.radiiKm[cfg.radiiKm.length - 1];
        const [near] = (await this.d.geo.search(cfg.city, point, Math.max(radius, 500), cfg.geoSearchLimit)).filter((g) => g.driverId === id);
        const distanceKm = near?.distanceKm ?? radius;
        const scores = await this.d.repo.getScores([id]);
        const result = scoreDriver(this.toScoringCandidate(eligible[0], distanceKm, scores.get(id), false), { ...filter, searchRadiusKm: radius, preferredDriverId: id, now: this.now() }, cfg);
        return { attempts, selected: [{ driverId: id, distanceKm, lat: near?.lat, lng: near?.lng, driver: eligible[0], result, radiusKm: radius }] };
      }
      attempts.push({ driverId: id, radiusKm: 0, outcome: online.has(id) ? 'SKIPPED_NOT_ELIGIBLE' : 'SKIPPED_OFFLINE', reason: 'Preferred driver unavailable; falling back to normal matching' });
    }

    for (const radiusKm of cfg.radiiKm) {
      const found = await this.d.geo.search(cfg.city, point, radiusKm, cfg.geoSearchLimit);
      const fresh: GeoCandidate[] = [];
      for (const g of found) {
        if (seen.has(g.driverId)) continue;
        seen.add(g.driverId);
        if (already.has(g.driverId)) {
          attempts.push({ driverId: g.driverId, radiusKm, distanceKm: g.distanceKm, outcome: 'SKIPPED_ALREADY_OFFERED' });
          continue;
        }
        fresh.push(g);
      }
      if (!fresh.length) continue;

      const online = await this.d.geo.onlineAmong(fresh.map((g) => g.driverId));
      const live: GeoCandidate[] = [];
      for (const g of fresh) {
        if (!online.has(g.driverId)) {
          attempts.push({ driverId: g.driverId, radiusKm, distanceKm: g.distanceKm, outcome: 'SKIPPED_OFFLINE', reason: 'No heartbeat in the last 90 s' });
          continue;
        }
        if (await this.d.fairness.isRateLimited(g.driverId, cfg.maxHourlyJobs)) {
          attempts.push({ driverId: g.driverId, radiusKm, distanceKm: g.distanceKm, outcome: 'SKIPPED_RATE_LIMITED', reason: `More than ${cfg.maxHourlyJobs} jobs this hour` });
          continue;
        }
        live.push(g);
      }
      if (!live.length) continue;

      const eligible = await this.d.supply.eligible(live.map((g) => g.driverId), filter);
      const byId = new Map(eligible.map((e) => [e.driverId, e]));
      const scores = await this.d.repo.getScores([...byId.keys()]);
      const candidates: Candidate[] = [];
      for (const g of live) {
        const driver = byId.get(g.driverId);
        if (!driver) {
          attempts.push({ driverId: g.driverId, radiusKm, distanceKm: g.distanceKm, outcome: 'SKIPPED_NOT_ELIGIBLE', reason: 'KYC, vehicle, capacity, lock or active trip' });
          continue;
        }
        const cooldown = await this.d.fairness.inCooldown(g.driverId);
        const result = scoreDriver(
          this.toScoringCandidate(driver, g.distanceKm, scores.get(g.driverId), cooldown),
          { ...filter, searchRadiusKm: radiusKm, preferredDriverId: run.preferredDriverId, now: this.now() },
          cfg,
        );
        candidates.push({ ...g, driver, result, radiusKm });
      }
      if (candidates.length) {
        const ranked = rankDrivers(candidates.map((c) => ({ ...c, score: c.result.score })));
        return { attempts, selected: ranked };
      }
    }
    return { attempts, selected: [] };
  }

  private toScoringCandidate(d: EligibleDriver, distanceKm: number, local: { ratingAvg: number; ratingCount: number; completedTrips: number; lastTripEndedAt: Date | null; cancelledRecently: boolean } | undefined, inCooldown: boolean) {
    return {
      driverId: d.driverId,
      distanceKm,
      ratingAvg: d.ratingAvg ?? local?.ratingAvg ?? 0,
      ratingCount: d.ratingCount ?? local?.ratingCount ?? 0,
      completedTrips: d.completedTrips ?? local?.completedTrips ?? 0,
      capacityKg: d.activeVehicle?.capacityKg ?? null,
      capacityM3: d.activeVehicle?.capacityM3 ?? null,
      vehicleCategoryCode: d.activeVehicle?.vehicleCategoryCode ?? null,
      idleSince: d.idleSince ?? d.lastTripEndedAt ?? local?.lastTripEndedAt?.toISOString() ?? null,
      cancelledRecently: local?.cancelledRecently ?? false,
      inCooldown,
    };
  }

  /** Take the top N and lock them in Supply (TTL 35 s); a failed lock moves to the next driver. */
  private async lockAndBuildOffers(run: RunRecord, ranked: Candidate[], attempts: AttemptInput[], cfg: MatchConfig): Promise<NewOffer[]> {
    const offers: NewOffer[] = [];
    const now = this.now();
    for (const c of ranked) {
      const base = { driverId: c.driverId, radiusKm: c.radiusKm, distanceKm: round(c.distanceKm, 3), score: round(c.result.score, 4), factors: { ...c.result.factors, boost: c.result.boost, penalty: c.result.penalty } };
      if (offers.length >= cfg.topN) {
        attempts.push({ ...base, outcome: 'NOT_SELECTED', reason: `Outside top ${cfg.topN}` });
        continue;
      }
      let locked = false;
      try {
        locked = await this.d.supply.lock(c.driverId, run.orderId, cfg.lockTtlSeconds);
      } catch (err: any) {
        this.log.warn({ driverId: c.driverId, err: err?.message }, 'Driver lock call failed');
      }
      if (!locked) {
        attempts.push({ ...base, outcome: 'SKIPPED_LOCKED', reason: 'Driver is locked for another offer' });
        continue;
      }
      let etaSeconds = Math.round(c.distanceKm * 120);
      let distanceMeters = Math.round(c.distanceKm * 1000);
      const at = c.lat != null && c.lng != null ? { lat: c.lat, lng: c.lng } : null;
      if (at) {
        try {
          const tt = await this.d.travelTime.estimate(at, { lat: run.pickupLat, lng: run.pickupLng });
          etaSeconds = tt.durationSeconds;
          distanceMeters = tt.distanceMeters;
        } catch {
          /* keep estimate */
        }
      }
      attempts.push({ ...base, outcome: 'OFFERED' });
      offers.push({
        driverId: c.driverId,
        vehicleId: c.driver.activeVehicle?.id ?? null,
        score: c.result.score,
        distanceToPickupMeters: distanceMeters,
        etaSeconds,
        priceSantim: run.priceSantim,
        expiresAt: new Date(now.getTime() + cfg.offerTtlSeconds * 1000),
      });
    }
    return offers;
  }

  private async pushOffers(run: RunRecord, offers: OfferRecord[], cfg: MatchConfig): Promise<void> {
    const surge = this.d.isSurge ? await this.d.isSurge(cfg.city).catch(() => false) : false;
    for (const o of offers) {
      const view = toOfferView(o, run);
      await this.d.realtime.emit([Rooms.driver(o.driverId)], RealtimeEvents.OFFER_NEW, {
        offerId: o.id,
        orderId: o.orderId,
        pickup: view.order.pickup,
        dropoff: view.order.dropoff,
        distanceKm: view.order.routeDistanceKm,
        distanceToPickupKm: round(o.distanceToPickupMeters / 1000, 1),
        priceSantim: o.priceSantim,
        currency: 'ETB',
        expiresAt: o.expiresAt.toISOString(),
        surge,
      });
    }
  }

  private async exhaust(run: RunRecord, reason: string): Promise<void> {
    if (await this.d.repo.exhaustRun(run.id, reason)) {
      this.log.info({ orderId: run.orderId, batches: run.batch, reason }, 'Matching exhausted');
    }
  }

  /** Timer for a batch (or the sweeper): expire due offers, then continue with the next batch. */
  async expireDue(runId: string): Promise<void> {
    const expired = await this.d.repo.expireDue(runId, this.now());
    for (const o of expired) {
      await this.d.supply.unlock(o.driverId);
      await this.d.fairness.recordTimeout(o.driverId).catch(() => undefined);
      await this.d.realtime.emit([Rooms.driver(o.driverId)], RealtimeEvents.OFFER_CANCELLED, { offerId: o.id, orderId: o.orderId, reason: 'EXPIRED' });
    }
    await this.runBatch(runId);
  }

  async sweepOverdue(): Promise<number> {
    const runIds = await this.d.repo.runsWithOverdueOffers(new Date(this.now().getTime() - 5000), 100);
    for (const id of runIds) await this.expireDue(id);
    return runIds.length;
  }

  // ================================================================= driver actions

  /** First accept wins: Redis lock + DB unique index on one ACCEPTED offer per order (design 5.8 step 8). */
  async accept(offerId: string, driverId: string): Promise<{ offer: ReturnType<typeof toOfferView>; replayed: boolean }> {
    const offer = await this.d.repo.getOffer(offerId);
    if (!offer) throw ApiError.notFound('Offer not found', 'OFFER_NOT_FOUND');
    if (offer.driverId !== driverId) throw ApiError.forbidden('Offer does not belong to this driver', 'OFFER_NOT_YOURS');

    let token: string | null = null;
    const deadline = Date.now() + 2000;
    while (!(token = await this.d.acceptLock.acquire(offer.orderId, 5000))) {
      if (Date.now() > deadline) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    try {
      const outcome = await this.d.repo.acceptOffer(offerId, driverId, this.now());
      switch (outcome.kind) {
        case 'NOT_FOUND':
          throw ApiError.notFound('Offer not found', 'OFFER_NOT_FOUND');
        case 'FORBIDDEN':
          throw ApiError.forbidden('Offer does not belong to this driver', 'OFFER_NOT_YOURS');
        case 'TAKEN':
          throw ApiError.conflict('This offer was accepted by another driver.', 'OFFER_ALREADY_TAKEN', { offerId });
        case 'EXPIRED':
          throw ApiError.conflict('Offer expired', 'OFFER_EXPIRED', { offerId });
        case 'NOT_ACTIVE':
          throw ApiError.conflict(`Offer is no longer active (${outcome.status})`, 'OFFER_NOT_ACTIVE', { offerId, status: outcome.status });
        case 'IDEMPOTENT': {
          const run = await this.d.repo.getRun(outcome.offer.runId);
          return { offer: toOfferView(outcome.offer, run), replayed: true };
        }
        case 'ACCEPTED': {
          await this.afterAccept(outcome.offer, outcome.cancelled);
          return { offer: toOfferView(outcome.offer, outcome.run), replayed: false };
        }
      }
    } finally {
      if (token) await this.d.acceptLock.release(offer.orderId, token).catch(() => undefined);
    }
    throw ApiError.internal();
  }

  private async afterAccept(winner: OfferRecord, cancelled: OfferRecord[]): Promise<void> {
    const cfg = (await this.d.repo.getConfig()).config;
    for (const o of cancelled) {
      await this.d.supply.unlock(o.driverId);
      await this.d.realtime.emit([Rooms.driver(o.driverId)], RealtimeEvents.OFFER_CANCELLED, { offerId: o.id, orderId: o.orderId, reason: 'TAKEN' });
    }
    // The winner's busy state now comes from order.assigned in Supply; free the short lock.
    await this.d.supply.unlock(winner.driverId);
    await this.d.fairness.recordAccepted(winner.driverId, cfg.cooldownMinutes).catch(() => undefined);
  }

  async reject(offerId: string, driverId: string, reason: string | null): Promise<ReturnType<typeof toOfferView>> {
    const outcome = await this.d.repo.rejectOffer(offerId, driverId, reason, this.now());
    if (outcome.kind === 'NOT_FOUND') throw ApiError.notFound('Offer not found', 'OFFER_NOT_FOUND');
    if (outcome.kind === 'FORBIDDEN') throw ApiError.forbidden('Offer does not belong to this driver', 'OFFER_NOT_YOURS');
    if (outcome.kind === 'NOT_ACTIVE') throw ApiError.conflict(`Offer is no longer active (${outcome.status})`, 'OFFER_NOT_ACTIVE');
    await this.d.supply.unlock(driverId);
    await this.d.fairness.recordRejection(driverId).catch(() => undefined);
    if (outcome.pendingLeft === 0) await this.d.scheduler.scheduleNextBatch(outcome.offer.runId, 0);
    return toOfferView(outcome.offer, await this.d.repo.getRun(outcome.offer.runId));
  }

  // ================================================================= order events

  /** order.cancelled: cancel open offers and release locks. */
  async cancelOrder(orderId: string, reason = 'ORDER_CANCELLED'): Promise<number> {
    const cancelled = await this.d.repo.cancelOrder(orderId, reason, this.now());
    for (const o of cancelled) {
      await this.d.supply.unlock(o.driverId);
      await this.d.realtime.emit([Rooms.driver(o.driverId)], RealtimeEvents.OFFER_CANCELLED, { offerId: o.id, orderId, reason });
    }
    return cancelled.length;
  }

  // ================================================================= customer-chosen driver (old feature)

  private async ownedSearchingOrder(orderId: string, actor: Actor): Promise<OrderSnapshot> {
    const order = await this.d.orders.getOrder(orderId);
    if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    if (order.customerId !== actor.id && !isAdmin(actor)) throw ApiError.forbidden('Not your order');
    return order;
  }

  async eligibleDriversForOrder(orderId: string, actor: Actor) {
    const order = await this.ownedSearchingOrder(orderId, actor);
    if (order.status !== OrderStatus.SEARCHING) {
      throw ApiError.unprocessable('Drivers can be chosen only while the order is SEARCHING', 'INVALID_ORDER_STATE', { status: order.status });
    }
    const cfg = (await this.d.repo.getConfig()).config;
    const radius = cfg.radiiKm[cfg.radiiKm.length - 1];
    const found = await this.d.geo.search(cfg.city, order.pickup, radius, cfg.geoSearchLimit);
    const online = await this.d.geo.onlineAmong(found.map((f) => f.driverId));
    const live = found.filter((f) => online.has(f.driverId));
    const eligible = await this.d.supply.eligible(live.map((f) => f.driverId), {
      vehicleCategory: order.vehicleCategoryCode,
      weightKg: order.weightKg,
      volumeM3: order.volumeM3,
    });
    const dist = new Map(live.map((f) => [f.driverId, f.distanceKm]));
    return eligible
      .map((e) => {
        const distanceKm = round(dist.get(e.driverId) ?? radius, 2);
        return {
          driverUserId: e.driverId,
          fullName: e.fullName ?? null,
          ratingAvg: e.ratingAvg ?? 0,
          ratingCount: e.ratingCount ?? 0,
          completedTrips: e.completedTrips ?? 0,
          vehicleType: e.activeVehicle?.vehicleType ?? null,
          vehicleCategoryCode: e.activeVehicle?.vehicleCategoryCode ?? null,
          plateNumber: e.activeVehicle?.plateNumber ?? null,
          distanceKm,
          etaMinutes: Math.max(1, Math.round(distanceKm * 2)),
        };
      })
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }

  async selectDriver(orderId: string, actor: Actor, driverId: string): Promise<{ offerId: string; offer: ReturnType<typeof toOfferView> }> {
    const order = await this.ownedSearchingOrder(orderId, actor);
    if (order.status !== OrderStatus.SEARCHING) {
      throw ApiError.unprocessable('A driver can be chosen only while the order is SEARCHING', 'INVALID_ORDER_STATE', { status: order.status });
    }
    const cfg = (await this.d.repo.getConfig()).config;
    let run = await this.d.repo.findRunningRun(orderId);
    if (run) {
      const pending = await this.d.repo.activeDriverOffers(driverId, this.now());
      const existing = pending.find((o) => o.orderId === orderId);
      if (existing) return { offerId: existing.id, offer: toOfferView(existing, run) };
      if ((await this.d.repo.offeredDriverIds(run.id)).has(driverId)) {
        throw ApiError.conflict('This driver already answered an offer for this order', 'DRIVER_ALREADY_OFFERED');
      }
    } else {
      run = await this.d.repo.createRun({
        orderId,
        customerId: order.customerId,
        source: 'CUSTOMER_SELECTED',
        maxBatches: cfg.maxBatches,
        pickupLat: order.pickup.lat,
        pickupLng: order.pickup.lng,
        dropoffLat: order.dropoff?.lat ?? null,
        dropoffLng: order.dropoff?.lng ?? null,
        pickupCity: order.pickup.city ?? null,
        vehicleCategory: order.vehicleCategoryCode ?? null,
        weightKg: order.weightKg ?? null,
        volumeM3: order.volumeM3 ?? null,
        priceSantim: order.quote?.subtotalSantim ?? order.quote?.totalSantim ?? null,
        preferredDriverId: driverId,
        preferredDate: null,
        orderSnapshot: this.compactSnapshot(order),
      });
    }
    const [driver] = await this.d.supply.eligible([driverId], { vehicleCategory: order.vehicleCategoryCode, weightKg: order.weightKg, volumeM3: order.volumeM3 });
    if (!driver) throw ApiError.unprocessable('This driver is not available for this order', 'DRIVER_NOT_ELIGIBLE');
    if (!(await this.d.supply.lock(driverId, orderId, cfg.lockTtlSeconds))) throw ApiError.conflict('Driver is busy with another offer', 'DRIVER_BUSY');

    const distanceKm = haversineKm({ lat: run.pickupLat, lng: run.pickupLng }, order.pickup);
    const batch = Math.max(run.batch, 1);
    if (run.batch === 0) await this.d.repo.claimNextBatch(run.id, 0);
    const scores = await this.d.repo.getScores([driverId]);
    const result = scoreDriver(this.toScoringCandidate(driver, distanceKm, scores.get(driverId), false), { searchRadiusKm: cfg.radiiKm[cfg.radiiKm.length - 1], weightKg: order.weightKg, volumeM3: order.volumeM3, vehicleCategory: order.vehicleCategoryCode, now: this.now() }, cfg);
    const [created] = await this.d.repo.insertBatch(
      run,
      batch,
      [{ driverId, radiusKm: 0, score: round(result.score, 4), factors: result.factors, outcome: 'OFFERED', reason: 'Chosen by the customer' }],
      [{
        driverId,
        vehicleId: driver.activeVehicle?.id ?? null,
        score: result.score,
        distanceToPickupMeters: 0,
        etaSeconds: 0,
        priceSantim: run.priceSantim,
        expiresAt: new Date(this.now().getTime() + cfg.offerTtlSeconds * 1000),
      }],
    );
    await this.pushOffers(run, [created], cfg);
    await this.d.scheduler.scheduleBatchTimeout(run.id, batch, cfg.offerTtlSeconds * 1000 + 500);
    return { offerId: created.id, offer: toOfferView(created, run) };
  }

  /** Matching status for the order owner (old GET /matching/:id/status). */
  async status(orderId: string, actor: Actor) {
    const run = await this.d.repo.latestRun(orderId);
    if (!run) {
      // Check ownership through Order so a stranger cannot probe order ids.
      await this.ownedSearchingOrder(orderId, actor);
      return { orderId, status: 'NOT_STARTED', runId: null, batch: 0, maxBatches: 0, offers: [] };
    }
    if (run.customerId && run.customerId !== actor.id && !isAdmin(actor)) throw ApiError.forbidden('Not your order');
    if (!run.customerId) await this.ownedSearchingOrder(orderId, actor);
    const details = (await this.d.repo.listRunsWithDetails(orderId)).find((r) => r.id === run.id);
    const offers = (details?.offers ?? []).map((o) => ({ id: o.id, driverId: o.driverId, status: o.status, batch: o.batch, expiresAt: o.expiresAt.toISOString(), respondedAt: o.respondedAt?.toISOString() ?? null }));
    return {
      orderId,
      runId: run.id,
      status: run.status,
      source: run.source,
      batch: run.batch,
      maxBatches: run.maxBatches,
      assignedDriverId: run.assignedDriverId,
      startedAt: run.startedAt.toISOString(),
      finishedAt: run.finishedAt?.toISOString() ?? null,
      offers,
    };
  }

  // ================================================================= stats events

  async onTripDelivered(p: EventPayloads['trip.delivered']): Promise<void> {
    await this.d.repo.incrementScore(p.driverId, 'completedTrips', { lastTripEndedAt: this.now() });
    await this.suggestReturnTrips(p.driverId, p.orderId);
  }

  /** Old ReturnTripService: suggest open orders that start where the driver just delivered. */
  private async suggestReturnTrips(driverId: string, orderId: string): Promise<void> {
    try {
      const order = await this.d.orders.getOrder(orderId);
      const city = order?.dropoff?.city ?? order?.dropoff?.region;
      if (!city) return;
      const runs = (await this.d.repo.runningRunsInCity(city, 3)).filter((r) => r.orderId !== orderId);
      if (!runs.length) return;
      await this.d.notify.notify(driverId, 'return_trip_suggestion', { city, orderIds: runs.map((r) => r.orderId), count: runs.length });
    } catch (err: any) {
      this.log.debug({ err: err?.message }, 'Return-trip suggestion skipped');
    }
  }

  async onTripCancelled(p: EventPayloads['trip.cancelled']): Promise<void> {
    if (p.driverId && (p.cancelledBy ?? '').toUpperCase() === 'DRIVER') {
      await this.d.repo.incrementScore(p.driverId, 'cancelledTrips', { cancelledRecently: true });
    }
  }

  async onReviewCreated(p: EventPayloads['review.created']): Promise<void> {
    if (p.reviewedUserId && p.reviewedUserId !== p.driverId) return; // driver reviewing the customer
    await this.d.repo.addRating(p.driverId, p.rating);
  }

  async onRatingUpdated(p: EventPayloads['rating.updated']): Promise<void> {
    if (p.userId && p.userId !== p.driverId) return;
    if (p.ratingCount != null) await this.d.repo.setRating(p.driverId, p.rating, p.ratingCount);
  }
}

const round = (v: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};
