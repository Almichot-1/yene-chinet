import { baseEnvSchema, databaseEnvSchema, envBool, loadConfig, readPem, z } from '@yc/config';

const schema = baseEnvSchema.merge(databaseEnvSchema).extend({
  SERVICE_NAME: z.string().default('trip-service'),
  PORT: z.coerce.number().default(3070),
  /** BullMQ timers (auto-confirm, location writes, cleanup). Off in unit tests. */
  QUEUES_ENABLED: envBool(true),
  OSRM_BASE_URL: z.string().default('https://router.project-osrm.org'),
  OSRM_TIMEOUT_MS: z.coerce.number().default(5000),
  /** Arrive-pickup must be within this distance of the pickup point (design 5.9 "GPS near pickup"). */
  ARRIVAL_RADIUS_METERS: z.coerce.number().default(500),
  /** When true, a far-away arrival is accepted and flagged instead of rejected. */
  ALLOW_ARRIVAL_OUTSIDE_RADIUS: envBool(false),
  /** Pickup/delivery auto-confirm when the customer does not confirm (design 5.9: 10 minutes). */
  AUTO_CONFIRM_MINUTES: z.coerce.number().default(10),
  /** Raw GPS retention (design 5.9: 90 days). */
  LOCATION_RETENTION_DAYS: z.coerce.number().default(90),
  /** Minimum seconds between two ETA computations for one trip (design 5.9: every minute). */
  ETA_REFRESH_SECONDS: z.coerce.number().default(60),
  /** Average truck speed used by the haversine ETA fallback. */
  FALLBACK_SPEED_KMH: z.coerce.number().default(40),
  S3_BUCKET: z.string().default('yc-proofs'),
});

export const config = loadConfig(schema);
export const jwtPublicKey = (): string | undefined => readPem(config.JWT_PUBLIC_KEY, config.JWT_PUBLIC_KEY_FILE);
