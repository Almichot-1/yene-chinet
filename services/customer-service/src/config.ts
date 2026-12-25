import { baseEnvSchema, databaseEnvSchema, loadConfig, z } from '@yc/config';

const schema = baseEnvSchema.merge(databaseEnvSchema).extend({
  SERVICE_NAME: z.string().default('customer-service'),
  PORT: z.coerce.number().default(3020),
  S3_BUCKET: z.string().default('yc-profile'),
});

export const config = loadConfig(schema);
