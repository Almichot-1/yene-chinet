import type { MatchConfig } from './match-config';

/**
 * Driver scoring (design 5.8 step 4): distance 40%, rating 20%, completed trips 15%,
 * vehicle fit 15%, idle time 10% — weights from match_config. Boosts and penalties
 * (new driver, preferred driver, recent cancellation, cooldown) come from the old engine.
 * Pure function: no I/O, fully unit-tested.
 */
export interface ScoringCandidate {
  driverId: string;
  distanceKm: number;
  ratingAvg: number;
  ratingCount: number;
  completedTrips: number;
  /** Vehicle capacity, when known. */
  capacityKg?: number | null;
  capacityM3?: number | null;
  vehicleCategoryCode?: string | null;
  /** When the driver last finished a trip or came online (ISO), for the idle factor. */
  idleSince?: string | null;
  cancelledRecently?: boolean;
  inCooldown?: boolean;
}

export interface ScoringContext {
  searchRadiusKm: number;
  weightKg?: number | null;
  volumeM3?: number | null;
  vehicleCategory?: string | null;
  preferredDriverId?: string | null;
  now?: Date;
}

export interface FactorDetail {
  value: number;
  weight: number;
  contribution: number;
}

export interface ScoreResult {
  driverId: string;
  score: number;
  rawScore: number;
  boost: number;
  penalty: number;
  factors: Record<'distance' | 'rating' | 'completedTrips' | 'vehicleFit' | 'idleTime', FactorDetail>;
}

export const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** 1 at the pickup, 0 at the edge of the search radius. */
export const distanceScore = (distanceKm: number, radiusKm: number): number =>
  radiusKm <= 0 ? 0 : 1 - clamp01(Math.min(distanceKm, radiusKm) / radiusKm);

/** Rating / 5. A driver with no ratings yet gets a neutral 0.5 (old engine used 0 for 0-avg). */
export const ratingScore = (avg: number, count: number): number => (count <= 0 ? 0.5 : clamp01(avg / 5));

export const completedTripsScore = (completed: number, saturation: number): number => clamp01(completed / Math.max(1, saturation));

/**
 * How well the vehicle fits the load: the smallest vehicle that still fits scores highest
 * (load / capacity). Unknown load or capacity -> neutral 0.5. Over capacity -> 0
 * (supply-service already filters these; defensive).
 */
export function vehicleFitScore(c: Pick<ScoringCandidate, 'capacityKg' | 'capacityM3' | 'vehicleCategoryCode'>, ctx: ScoringContext): number {
  const parts: number[] = [];
  if (ctx.weightKg && c.capacityKg) {
    if (ctx.weightKg > c.capacityKg) return 0;
    parts.push(ctx.weightKg / c.capacityKg);
  }
  if (ctx.volumeM3 && c.capacityM3) {
    if (ctx.volumeM3 > c.capacityM3) return 0;
    parts.push(ctx.volumeM3 / c.capacityM3);
  }
  let fit = parts.length ? Math.max(...parts) : 0.5;
  if (ctx.vehicleCategory && c.vehicleCategoryCode && ctx.vehicleCategory === c.vehicleCategoryCode) {
    fit = Math.max(fit, 0.75);
  }
  return clamp01(fit);
}

/** Longer idle -> higher score (fairness), saturating at `saturationMinutes`. Unknown -> 0.5. */
export function idleTimeScore(idleSince: string | null | undefined, saturationMinutes: number, now: Date): number {
  if (!idleSince) return 0.5;
  const t = Date.parse(idleSince);
  if (!Number.isFinite(t)) return 0.5;
  const minutes = Math.max(0, (now.getTime() - t) / 60_000);
  return clamp01(minutes / Math.max(1, saturationMinutes));
}

export function scoreDriver(c: ScoringCandidate, ctx: ScoringContext, cfg: MatchConfig): ScoreResult {
  const now = ctx.now ?? new Date();
  const w = cfg.weights;
  const values = {
    distance: distanceScore(c.distanceKm, ctx.searchRadiusKm),
    rating: ratingScore(c.ratingAvg, c.ratingCount),
    completedTrips: completedTripsScore(c.completedTrips, cfg.completedTripsSaturation),
    vehicleFit: vehicleFitScore(c, ctx),
    idleTime: idleTimeScore(c.idleSince, cfg.idleSaturationMinutes, now),
  };
  const factors = Object.fromEntries(
    (Object.keys(values) as (keyof typeof values)[]).map((k) => [
      k,
      { value: values[k], weight: w[k], contribution: values[k] * w[k] },
    ]),
  ) as ScoreResult['factors'];
  const totalWeight = w.distance + w.rating + w.completedTrips + w.vehicleFit + w.idleTime;
  const rawScore = totalWeight > 0 ? Object.values(factors).reduce((s, f) => s + f.contribution, 0) / totalWeight : 0;

  let boost = 0;
  let penalty = 0;
  if (c.completedTrips < cfg.newDriverThresholdTrips) boost += cfg.boosts.newDriver;
  if (ctx.preferredDriverId && ctx.preferredDriverId === c.driverId) boost += cfg.boosts.preferredDriver;
  if (c.cancelledRecently) penalty += cfg.penalties.recentCancellation;
  if (c.inCooldown) penalty += cfg.penalties.cooldown;

  return { driverId: c.driverId, score: clamp01(rawScore + boost - penalty), rawScore, boost, penalty, factors };
}

/** Highest score first; ties broken by distance, then driverId (deterministic). */
export function rankDrivers<T extends { score: number; distanceKm: number; driverId: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => b.score - a.score || a.distanceKm - b.distanceKm || a.driverId.localeCompare(b.driverId));
}
