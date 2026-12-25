import { baseEnvSchema, databaseEnvSchema, envBool, loadConfig, readPem, z } from '@yc/config';

const schema = baseEnvSchema.merge(databaseEnvSchema).extend({
  SERVICE_NAME: z.string().default('admin-service'),
  PORT: z.coerce.number().default(3100),
  /** Background jobs (dashboard snapshot refresh). Off in unit tests. */
  JOBS_ENABLED: envBool(true),
  SNAPSHOT_REFRESH_SECONDS: z.coerce.number().int().positive().default(60),
  /** A snapshot older than this is recomputed on read. */
  SNAPSHOT_MAX_AGE_SECONDS: z.coerce.number().int().positive().default(120),
  /** Disputes are allowed in DELIVERED within this window (design 5.12: 48 hours). */
  DISPUTE_WINDOW_HOURS: z.coerce.number().int().positive().default(48),
  EXPORT_MAX_ROWS: z.coerce.number().int().positive().default(10000),
  S3_BUCKET: z.string().default('yc-exports'),
  /** Public URL of the Realtime Gateway, returned by GET /admin/ws/fleet. */
  REALTIME_PUBLIC_URL: z.string().default('http://localhost:3001'),
});

export const config = loadConfig(schema);
export type AdminConfig = typeof config;

export const jwtPublicKey = (): string | undefined => readPem(config.JWT_PUBLIC_KEY, config.JWT_PUBLIC_KEY_FILE);
