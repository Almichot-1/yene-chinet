import { readFileSync } from 'fs';
import { z, ZodRawShape, ZodObject } from 'zod';

/**
 * Shared environment schema (design Section 10: config from ConfigMaps/secrets).
 * Every service extends `baseEnvSchema` with its own keys and calls `loadConfig`.
 */

const bool = (def: boolean) =>
  z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => (v === undefined ? def : typeof v === 'boolean' ? v : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

export const envBool = bool;

export const baseEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  SERVICE_NAME: z.string().min(1),
  PORT: z.coerce.number().int().positive(),
  LOG_LEVEL: z.string().default('info'),
  /** Comma separated Kafka brokers, e.g. `redpanda:9092`. */
  KAFKA_BROKERS: z.string().default('localhost:19092'),
  KAFKA_ENABLED: bool(true),
  REDIS_URL: z.string().default('redis://localhost:6380'),
  /** RS256 public key for access tokens (PEM). Either inline or a file path. */
  JWT_PUBLIC_KEY: z.string().optional(),
  JWT_PUBLIC_KEY_FILE: z.string().optional(),
  JWT_ISSUER: z.string().default('yene-chinet-identity'),
  /** Shared secret used to sign short-lived service tokens for /internal/* calls. */
  INTERNAL_SERVICE_SECRET: z.string().min(16).default('dev-only-internal-service-secret-change-me'),
});

export type BaseEnv = z.infer<typeof baseEnvSchema>;

/** Database URL is required for the 10 business services, not for the gateways. */
export const databaseEnvSchema = z.object({
  DATABASE_URL: z.string().min(1),
});

export function loadConfig<T extends ZodRawShape>(
  schema: ZodObject<T>,
  source: NodeJS.ProcessEnv = process.env,
): z.infer<ZodObject<T>> {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return parsed.data;
}

/** Reads a PEM value from either `VALUE` or `VALUE_FILE`. Literal `\n` sequences are expanded. */
export function readPem(inline?: string, file?: string): string | undefined {
  if (inline && inline.trim()) return inline.replace(/\\n/g, '\n');
  if (file && file.trim()) {
    try {
      return readFileSync(file, 'utf8');
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** Known services and default local ports (Docker service names double as hostnames). */
export const SERVICES = {
  'api-gateway': 3000,
  'realtime-gateway': 3001,
  'identity-service': 3010,
  'customer-service': 3020,
  'supply-service': 3030,
  'fleet-service': 3040,
  'order-service': 3050,
  'matching-service': 3060,
  'trip-service': 3070,
  'payment-service': 3080,
  'notification-service': 3090,
  'admin-service': 3100,
} as const;

export type ServiceName = keyof typeof SERVICES;

/**
 * Base URL of another service. Reads `<NAME>_URL` (e.g. `SUPPLY_SERVICE_URL`),
 * falls back to `http://localhost:<port>`.
 */
export function serviceUrl(name: ServiceName, env: NodeJS.ProcessEnv = process.env): string {
  const key = `${name.toUpperCase().replace(/-/g, '_')}_URL`;
  return (env[key] && env[key]!.replace(/\/$/, '')) || `http://localhost:${SERVICES[name]}`;
}

export { z };
