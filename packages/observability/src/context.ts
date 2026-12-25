import { AsyncLocalStorage } from 'async_hooks';
import { randomUUID } from 'crypto';

export interface RequestContext {
  requestId: string;
  correlationId: string;
  userId?: string;
  role?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export const runWithContext = <T>(ctx: RequestContext, fn: () => T): T => storage.run(ctx, fn);

export const getRequestContext = (): RequestContext | undefined => storage.getStore();

export const getCorrelationId = (): string | undefined => storage.getStore()?.correlationId;

export const newRequestId = (): string => `req_${randomUUID().replace(/-/g, '').slice(0, 16)}`;

/** Header names used across the platform (design Sections 5.1 and 8.1). */
export const Headers = {
  REQUEST_ID: 'x-request-id',
  CORRELATION_ID: 'x-correlation-id',
  USER_ID: 'x-user-id',
  USER_ROLE: 'x-user-role',
  ORG_ID: 'x-org-id',
  IDEMPOTENCY_KEY: 'idempotency-key',
} as const;
