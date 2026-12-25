/**
 * Reads the message of a failed request. Services answer with the design error
 * format { error: { code, message, details, requestId } } (design 8.1).
 */
export function apiErrorMessage(err: any, fallback = 'Request failed'): string {
  const body = err?.response?.data;
  return body?.error?.message || body?.message || err?.message || fallback;
}

export function apiErrorCode(err: any): string | undefined {
  return err?.response?.data?.error?.code;
}

/** Idempotency-Key for POSTs that create money or state (design 3.3 P5). */
export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
}
