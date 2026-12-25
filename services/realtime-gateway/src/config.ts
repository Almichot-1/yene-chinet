import { baseEnvSchema, loadConfig, readPem, z } from '@yc/config';
import { createLogger } from '@yc/observability';

const schema = baseEnvSchema.extend({
  SERVICE_NAME: z.string().default('realtime-gateway'),
  PORT: z.coerce.number().default(3001),
  /** Socket.IO CORS. Tokens (not cookies) authenticate, so `*` is acceptable in development. */
  CORS_ORIGINS: z.string().default('*'),
  /** Use the Redis adapter so many pods share rooms (design 5.2). */
  REDIS_ADAPTER_ENABLED: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => (v === undefined ? true : typeof v === 'boolean' ? v : v.toLowerCase() === 'true')),
  ORDER_LOOKUP_TIMEOUT_MS: z.coerce.number().default(1500),
});

export const config = loadConfig(schema);
export const jwtPublicKey = (): string | undefined => readPem(config.JWT_PUBLIC_KEY, config.JWT_PUBLIC_KEY_FILE);
export const logger = createLogger({ service: config.SERVICE_NAME });
