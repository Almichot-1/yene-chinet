import { baseEnvSchema, databaseEnvSchema, envBool, loadConfig, readPem, z } from '@yc/config';

const schema = baseEnvSchema.merge(databaseEnvSchema).extend({
  SERVICE_NAME: z.string().default('order-service'),
  PORT: z.coerce.number().default(3050),
  /** OSRM routing (design 5.7). Falls back to straight-line x road factor, marked estimated. */
  OSRM_BASE_URL: z.string().default('https://router.project-osrm.org'),
  OSRM_ENABLED: envBool(true),
  OSRM_TIMEOUT_MS: z.coerce.number().default(2000),
  /** Seed the initial pricing catalog (old prisma/seed.ts) when the catalog is empty. */
  SEED_PRICING: envBool(true),
  CATALOG_CACHE_SECONDS: z.coerce.number().default(60),
  /** Saga timers (design 6.5) */
  QUOTE_TTL_HOURS: z.coerce.number().default(24),
  UNPAID_TIMEOUT_MINUTES: z.coerce.number().default(30),
  DISPUTE_WINDOW_HOURS: z.coerce.number().default(48),
  SWEEP_INTERVAL_SECONDS: z.coerce.number().default(300),
  TIMERS_ENABLED: envBool(true),
  /** Scheduled shipments (old feature): earlier than this many hours becomes instant. */
  SCHEDULED_MIN_HOURS: z.coerce.number().default(3),
  /** Old emergency fallback: re-match a scheduled order still without a driver this many minutes before pickup. */
  SCHEDULED_FALLBACK_MINUTES: z.coerce.number().default(30),
  /** Counter-offer bound: +/- 15 % of the quoted total (design 5.7 "bounded"). */
  COUNTER_OFFER_BOUND_BPS: z.coerce.number().default(1500),
  /** Contract PDF (old pdf.service.ts) */
  CONTRACTS_ENABLED: envBool(true),
  PUPPETEER_EXECUTABLE_PATH: z.string().optional(),
  S3_BUCKET: z.string().default('yc-orders'),
});

export const config = loadConfig(schema);
export type OrderConfig = typeof config;
export const jwtPublicKey = (): string | undefined => readPem(config.JWT_PUBLIC_KEY, config.JWT_PUBLIC_KEY_FILE);
