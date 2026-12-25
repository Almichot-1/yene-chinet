import { createHash } from 'crypto';
import pino, { Logger } from 'pino';
import { getRequestContext } from './context';

/** Masks an Ethiopian or international phone number: 0911223344 -> 09******44 */
export const maskPhone = (phone?: string | null): string => {
  if (!phone) return '';
  const s = String(phone);
  if (s.length <= 4) return '*'.repeat(s.length);
  return s.slice(0, 2) + '*'.repeat(Math.max(0, s.length - 4)) + s.slice(-2);
};

export const maskEmail = (email?: string | null): string => {
  if (!email) return '';
  const [u, d] = String(email).split('@');
  if (!d) return '***';
  return `${u.slice(0, 1)}***@${d}`;
};

/** Logs carry a hashed user ID, not the raw one (design Section 10.3). */
export const hashUserId = (userId?: string | null): string | undefined =>
  userId ? createHash('sha256').update(userId).digest('hex').slice(0, 16) : undefined;

const REDACT_PATHS = [
  'password',
  'passwordHash',
  'newPassword',
  'token',
  'accessToken',
  'refreshToken',
  'code',
  'otp',
  'authorization',
  'req.headers.authorization',
  'req.headers.cookie',
  'headers.authorization',
  '*.password',
  '*.passwordHash',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.authorization',
  '*.cardNumber',
  '*.secret',
];

export interface CreateLoggerOptions {
  service: string;
  module?: string;
  level?: string;
}

/** JSON logger with service, module, request ID and correlation ID on every line. */
export function createLogger(opts: CreateLoggerOptions): Logger {
  return pino({
    level: opts.level ?? process.env.LOG_LEVEL ?? 'info',
    base: { service: opts.service, ...(opts.module ? { module: opts.module } : {}) },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    formatters: { level: (label) => ({ level: label }) },
    mixin() {
      const ctx = getRequestContext();
      if (!ctx) return {};
      return {
        requestId: ctx.requestId,
        correlationId: ctx.correlationId,
        ...(ctx.userId ? { userHash: hashUserId(ctx.userId) } : {}),
      };
    },
    hooks: {
      logMethod(args, method) {
        // Mask phone/email fields in the first object argument.
        const first = args[0] as unknown;
        if (first && typeof first === 'object' && !Array.isArray(first)) {
          const obj = { ...(first as Record<string, unknown>) };
          if (typeof obj.phone === 'string') obj.phone = maskPhone(obj.phone);
          if (typeof obj.email === 'string') obj.email = maskEmail(obj.email);
          (args as unknown[])[0] = obj;
        }
        return method.apply(this, args as Parameters<typeof method>);
      },
    },
  });
}

export type { Logger };
