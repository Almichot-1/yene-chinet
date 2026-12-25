import { baseEnvSchema, databaseEnvSchema, loadConfig, readPem, z } from '@yc/config';

const schema = baseEnvSchema.merge(databaseEnvSchema).extend({
  SERVICE_NAME: z.string().default('matching-service'),
  PORT: z.coerce.number().default(3060),
  /** Default city for the Redis GEO key `drivers:online:<city>` (written by supply-service). */
  MATCHING_CITY: z.string().default('addis-ababa'),
  /** Optional OSRM for driver->pickup ETA (old travel-time service). Empty = straight-line estimate. */
  OSRM_BASE_URL: z.string().optional(),
  /** Delay before the next batch when a batch found nobody (seconds). */
  MATCHING_EMPTY_BATCH_RETRY_SECONDS: z.coerce.number().default(20),
  /** Surge detection interval (old job matching.surge.detect). */
  MATCHING_SURGE_INTERVAL_SECONDS: z.coerce.number().default(300),
  /** Enables BullMQ workers (disable for unit tests / one-off scripts). */
  MATCHING_JOBS_ENABLED: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => (v === undefined ? true : typeof v === 'boolean' ? v : !['0', 'false', 'no', 'off'].includes(v.toLowerCase()))),
});

export const config = loadConfig(schema);
export type MatchingEnv = typeof config;
export const jwtPublicKey = (): string | undefined => readPem(config.JWT_PUBLIC_KEY, config.JWT_PUBLIC_KEY_FILE);
