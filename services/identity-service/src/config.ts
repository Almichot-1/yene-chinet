import { baseEnvSchema, databaseEnvSchema, envBool, loadConfig, readPem, z } from '@yc/config';

const schema = baseEnvSchema.merge(databaseEnvSchema).extend({
  SERVICE_NAME: z.string().default('identity-service'),
  PORT: z.coerce.number().default(3010),
  JWT_PRIVATE_KEY: z.string().optional(),
  JWT_PRIVATE_KEY_FILE: z.string().optional(),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(30),
  OTP_SECRET: z.string().min(16).default('dev-only-otp-secret-change-me-please'),
  OTP_TTL_MINUTES: z.coerce.number().default(5),
  OTP_MAX_ATTEMPTS: z.coerce.number().default(5),
  OTP_LENGTH: z.coerce.number().default(6),
  /** Dev-only fixed OTP. Honored only when OTP_BYPASS_ENABLED=true AND NODE_ENV=development. */
  OTP_BYPASS_ENABLED: envBool(false),
  OTP_BYPASS_CODE: z.string().optional(),
  /** 32-byte key (base64 or hex) for phone encryption and hashing. */
  PII_ENCRYPTION_KEY: z.string().default('ZGV2LW9ubHktcGlpLWtleS0zMi1ieXRlcy1sb25nISE='),
  BCRYPT_COST: z.coerce.number().default(12),
  LOGIN_MAX_FAILED: z.coerce.number().default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().default(15),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().optional(),
  GOOGLE_OAUTH_SCOPES: z.string().default('openid,email,profile'),
  /** Bootstrap SUPER_ADMIN on first start (dev / first deploy). */
  SEED_ADMIN_EMAIL: z.string().optional(),
  SEED_ADMIN_PASSWORD: z.string().optional(),
  SEED_ADMIN_PHONE: z.string().optional(),
  NOTIFICATION_SERVICE_URL: z.string().optional(),
});

export const config = loadConfig(schema);
export type IdentityConfig = typeof config;

export const jwtPrivateKey = (): string | undefined => readPem(config.JWT_PRIVATE_KEY, config.JWT_PRIVATE_KEY_FILE);
export const jwtPublicKey = (): string | undefined => readPem(config.JWT_PUBLIC_KEY, config.JWT_PUBLIC_KEY_FILE);
