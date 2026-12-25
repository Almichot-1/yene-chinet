import { z } from 'zod';

/**
 * Matching configuration (table match_config, design 5.8).
 * Defaults follow the design: radii 5/10/20 km, top 5, lock 35 s, offer 30 s,
 * 3 batches, weights distance 40 / rating 20 / completed trips 15 / vehicle fit 15 / idle 10.
 * Boosts/penalties and fairness limits are kept from the old engine.
 */
export const matchConfigSchema = z.object({
  city: z.string().min(1),
  radiiKm: z.array(z.number().positive().max(500)).min(1).max(10),
  topN: z.number().int().min(1).max(50),
  offerTtlSeconds: z.number().int().min(5).max(600),
  lockTtlSeconds: z.number().int().min(5).max(900),
  maxBatches: z.number().int().min(1).max(10),
  weights: z.object({
    distance: z.number().min(0),
    rating: z.number().min(0),
    completedTrips: z.number().min(0),
    vehicleFit: z.number().min(0),
    idleTime: z.number().min(0),
  }),
  /** Completed-trip count that gives the full trips score. */
  completedTripsSaturation: z.number().int().min(1),
  /** Idle minutes that give the full idle score. */
  idleSaturationMinutes: z.number().int().min(1),
  boosts: z.object({ newDriver: z.number().min(0).max(1), preferredDriver: z.number().min(0).max(1) }),
  penalties: z.object({ recentCancellation: z.number().min(0).max(1), cooldown: z.number().min(0).max(1) }),
  newDriverThresholdTrips: z.number().int().min(0),
  /** Old fairness rules: max accepted jobs per hour, cooldown after an accept. */
  maxHourlyJobs: z.number().int().min(1),
  cooldownMinutes: z.number().int().min(0),
  geoSearchLimit: z.number().int().min(1).max(1000),
});

export type MatchConfig = z.infer<typeof matchConfigSchema>;

export const DEFAULT_MATCH_CONFIG: MatchConfig = {
  city: 'addis-ababa',
  radiiKm: [5, 10, 20],
  topN: 5,
  offerTtlSeconds: 30,
  lockTtlSeconds: 35,
  maxBatches: 3,
  weights: { distance: 0.4, rating: 0.2, completedTrips: 0.15, vehicleFit: 0.15, idleTime: 0.1 },
  completedTripsSaturation: 50,
  idleSaturationMinutes: 120,
  boosts: { newDriver: 0.15, preferredDriver: 0.3 },
  penalties: { recentCancellation: 0.3, cooldown: 0.15 },
  newDriverThresholdTrips: 10,
  maxHourlyJobs: 3,
  cooldownMinutes: 5,
  geoSearchLimit: 200,
};

/** Partial update from PATCH /admin/matching/config (deep-merges nested objects). */
export const matchConfigPatchSchema = z.object({
  city: z.string().min(1).optional(),
  radiiKm: z.array(z.number().positive().max(500)).min(1).max(10).optional(),
  topN: z.number().int().min(1).max(50).optional(),
  offerTtlSeconds: z.number().int().min(5).max(600).optional(),
  lockTtlSeconds: z.number().int().min(5).max(900).optional(),
  maxBatches: z.number().int().min(1).max(10).optional(),
  weights: matchConfigSchema.shape.weights.partial().optional(),
  completedTripsSaturation: z.number().int().min(1).optional(),
  idleSaturationMinutes: z.number().int().min(1).optional(),
  boosts: matchConfigSchema.shape.boosts.partial().optional(),
  penalties: matchConfigSchema.shape.penalties.partial().optional(),
  newDriverThresholdTrips: z.number().int().min(0).optional(),
  maxHourlyJobs: z.number().int().min(1).optional(),
  cooldownMinutes: z.number().int().min(0).optional(),
  geoSearchLimit: z.number().int().min(1).max(1000).optional(),
  reason: z.string().trim().min(3, 'reason is required (audited change)').max(500),
});

export function mergeConfig(base: MatchConfig, patch: Partial<Omit<z.infer<typeof matchConfigPatchSchema>, 'reason'>>): MatchConfig {
  const merged = {
    ...base,
    ...Object.fromEntries(Object.entries(patch).filter(([k, v]) => v !== undefined && !['weights', 'boosts', 'penalties'].includes(k))),
    weights: { ...base.weights, ...(patch.weights ?? {}) },
    boosts: { ...base.boosts, ...(patch.boosts ?? {}) },
    penalties: { ...base.penalties, ...(patch.penalties ?? {}) },
  };
  const parsed = matchConfigSchema.parse(merged);
  parsed.radiiKm = [...parsed.radiiKm].sort((a, b) => a - b);
  return parsed;
}

/** Reads a stored config, filling any missing key from the defaults. */
export function normalizeConfig(stored: unknown): MatchConfig {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Partial<MatchConfig>;
  return matchConfigSchema.parse({
    ...DEFAULT_MATCH_CONFIG,
    ...s,
    weights: { ...DEFAULT_MATCH_CONFIG.weights, ...(s.weights ?? {}) },
    boosts: { ...DEFAULT_MATCH_CONFIG.boosts, ...(s.boosts ?? {}) },
    penalties: { ...DEFAULT_MATCH_CONFIG.penalties, ...(s.penalties ?? {}) },
  });
}
