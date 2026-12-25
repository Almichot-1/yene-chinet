import { CONFIG } from "../config";
import { session } from "./session";

/** Error in the design format { error: { code, message, details, requestId } } (design 8.1). */
export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  idempotent?: boolean;
  auth?: boolean;
}

const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

let refreshing: Promise<boolean> | null = null;

/** POST /auth/refresh {refreshToken}: the refresh token is rotated on every use. */
async function refreshTokens(): Promise<boolean> {
  const refreshToken = session.refreshToken;
  if (!refreshToken) return false;
  const res = await fetch(`${CONFIG.API_BASE_URL}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  });
  if (!res.ok) return false;
  const body = await res.json().catch(() => null);
  const access = body?.data?.tokens?.access?.token;
  if (!access) return false;
  session.setTokens(access, body?.data?.tokens?.refresh?.token, body?.data?.user);
  return true;
}

async function raw(path: string, opts: RequestOptions, retried = false): Promise<any> {
  const url = new URL(`${CONFIG.API_BASE_URL}${path}`);
  for (const [k, v] of Object.entries(opts.query ?? {})) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  }
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.auth !== false && session.accessToken) headers.Authorization = `Bearer ${session.accessToken}`;
  if (opts.idempotent) headers["Idempotency-Key"] = newKey();

  const res = await fetch(url, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });

  if (res.status === 401 && opts.auth !== false && !retried) {
    refreshing = refreshing ?? refreshTokens().finally(() => (refreshing = null));
    if (await refreshing) return raw(path, opts, true);
    session.clear();
  }

  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const e = body?.error;
    throw new ApiRequestError(res.status, e?.code ?? "HTTP_ERROR", e?.message ?? body?.message ?? `Request failed (${res.status})`, e?.details);
  }
  return body;
}

/** Returns `data` from the success envelope { success, data, message, meta }. */
export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const body = await raw(path, opts);
  return body?.data as T;
}

export async function apiPaged<T>(path: string, opts: RequestOptions = {}): Promise<{ items: T[]; meta: PageMeta }> {
  const body = await raw(path, opts);
  const items = Array.isArray(body?.data) ? (body.data as T[]) : [];
  return { items, meta: body?.meta ?? { page: 1, limit: items.length, total: items.length } };
}

/** Re-issues the access token (e.g. to pick up the orgId claim after the org was created). */
export async function forceRefresh(): Promise<boolean> {
  refreshing = refreshing ?? refreshTokens().finally(() => (refreshing = null));
  return refreshing;
}

export const errorText = (err: unknown, fallback = "Something went wrong") =>
  err instanceof Error && err.message ? err.message : fallback;
