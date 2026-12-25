import { baseEnvSchema, databaseEnvSchema, envBool, loadConfig, z } from '@yc/config';

const schema = baseEnvSchema.merge(databaseEnvSchema).extend({
  SERVICE_NAME: z.string().default('notification-service'),
  PORT: z.coerce.number().default(3090),
  /** `mysmsethiopia` (real provider) or `log` (dev: logs a masked message). */
  SMS_PROVIDER: z.enum(['mysmsethiopia', 'log']).default('log'),
  MYSMSETHIOPIA_API_KEY: z.string().optional(),
  MYSMSETHIOPIA_BASE_URL: z.string().default('https://smsethiopia.et/api'),
  MYSMSETHIOPIA_SENDER_NAME: z.string().default('YeneChinet'),
  FIREBASE_SERVICE_ACCOUNT_JSON: z.string().optional(),
  FIREBASE_SERVICE_ACCOUNT_PATH: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(1025),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_SECURE: envBool(false),
  EMAIL_FROM: z.string().default('Yene-Chinet <no-reply@yenechinet.local>'),
  DELIVERY_ATTEMPTS: z.coerce.number().int().min(1).default(3),
  DELIVERY_BACKOFF_MS: z.coerce.number().int().min(10).default(2000),
  /** Upper bound of recipients for one broadcast (pages of 100 from Identity). */
  BROADCAST_MAX_RECIPIENTS: z.coerce.number().int().default(5000),
});

export const config = loadConfig(schema);
