import { baseEnvSchema, databaseEnvSchema, loadConfig, z } from '@yc/config';

const schema = baseEnvSchema.merge(databaseEnvSchema).extend({
  SERVICE_NAME: z.string().default('fleet-service'),
  PORT: z.coerce.number().default(3040),
  S3_BUCKET: z.string().default('yc-fleet'),
  /** Cron for the daily KPI snapshot job (BullMQ repeatable). */
  KPI_CRON: z.string().default('5 0 * * *'),
  INVITE_TTL_DAYS: z.coerce.number().default(7),
});

export const config = loadConfig(schema);
