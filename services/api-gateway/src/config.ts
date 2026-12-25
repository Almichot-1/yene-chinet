import { baseEnvSchema, loadConfig, readPem, z } from '@yc/config';

const schema = baseEnvSchema.extend({
  SERVICE_NAME: z.string().default('api-gateway'),
  PORT: z.coerce.number().default(3000),
  /** Comma separated allow-list for the web apps; `*` only in development. */
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:5174'),
  MAX_BODY_BYTES: z.coerce.number().default(10 * 1024 * 1024),
  RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().default(60),
  RATE_LIMIT_DEFAULT: z.coerce.number().default(300),
  RATE_LIMIT_AUTH: z.coerce.number().default(20),
  RATE_LIMIT_PAYMENTS: z.coerce.number().default(30),
  USER_VALIDATE_CACHE_SECONDS: z.coerce.number().default(60),
  PROXY_TIMEOUT_MS: z.coerce.number().default(30000),
});

export const config = loadConfig(schema);
export const jwtPublicKey = (): string | undefined => readPem(config.JWT_PUBLIC_KEY, config.JWT_PUBLIC_KEY_FILE);
