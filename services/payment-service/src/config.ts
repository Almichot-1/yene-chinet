import { baseEnvSchema, databaseEnvSchema, envBool, loadConfig, z } from '@yc/config';

const schema = baseEnvSchema.merge(databaseEnvSchema).extend({
  SERVICE_NAME: z.string().default('payment-service'),
  PORT: z.coerce.number().default(3080),
  /** live = real Chapa; mock = local demo checkout (refused in production). Default: mock when no secret. */
  CHAPA_MODE: z.enum(['live', 'mock']).optional(),
  CHAPA_SECRET_KEY: z.string().optional(),
  /** Secret used to sign webhooks (Chapa dashboard). Falls back to CHAPA_SECRET_KEY like the old backend. */
  CHAPA_WEBHOOK_SECRET: z.string().optional(),
  CHAPA_API_BASE_URL: z.string().default('https://api.chapa.co/v1'),
  CHAPA_TIMEOUT_MS: z.coerce.number().default(10000),
  /** Public base URL of the API Gateway, used for Chapa return/callback URLs. */
  PUBLIC_API_BASE_URL: z.string().default('http://localhost:3000'),
  /** Reuse a PENDING attempt younger than this instead of creating a new tx_ref. */
  CHECKOUT_REUSE_MINUTES: z.coerce.number().default(30),
  JOBS_ENABLED: envBool(true),
  REFUND_RECONCILE_EVERY_MINUTES: z.coerce.number().default(10),
});

const raw = loadConfig(schema);

const chapaMode: 'live' | 'mock' = raw.CHAPA_MODE ?? (raw.CHAPA_SECRET_KEY ? 'live' : 'mock');
if (chapaMode === 'mock' && raw.NODE_ENV === 'production') {
  throw new Error('CHAPA_MODE=mock is not allowed in production (set CHAPA_SECRET_KEY and CHAPA_MODE=live)');
}

export const config = { ...raw, CHAPA_MODE: chapaMode };
export type PaymentConfig = typeof config;
