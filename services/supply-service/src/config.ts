import { baseEnvSchema, databaseEnvSchema, envBool, loadConfig, readPem, z } from '@yc/config';

const schema = baseEnvSchema.merge(databaseEnvSchema).extend({
  SERVICE_NAME: z.string().default('supply-service'),
  PORT: z.coerce.number().default(3030),
  /** Default city for the Redis GEO key drivers:online:<city>. */
  DEFAULT_CITY: z.string().default('addis-ababa'),
  /** Comma separated cities swept by the presence job. */
  CITIES: z.string().default('addis-ababa'),
  /** Live presence TTL (design 5.5: no heartbeat for 90 s means OFFLINE). */
  PRESENCE_TTL_SECONDS: z.coerce.number().default(90),
  PRESENCE_SWEEP_INTERVAL_MS: z.coerce.number().default(30_000),
  DRIVER_LOCK_TTL_SECONDS: z.coerce.number().default(35),
  /** Commission paid to an agent for each approved onboarding (santim). */
  AGENT_COMMISSION_SANTIM: z.coerce.number().int().default(20_000),
  /** Days before insurance expiry when the reminder job fires. */
  INSURANCE_REMINDER_DAYS: z.coerce.number().default(7),
  QUEUE_ENABLED: envBool(true),
  STORAGE_ENABLED: envBool(true),
  S3_BUCKET: z.string().default('yc-kyc'),
  KYC_URL_TTL_SECONDS: z.coerce.number().default(300),
});

export const config = loadConfig(schema);
export type SupplyConfig = typeof config;
export const jwtPublicKey = (): string | undefined => readPem(config.JWT_PUBLIC_KEY, config.JWT_PUBLIC_KEY_FILE);
