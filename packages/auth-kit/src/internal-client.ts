import axios, { AxiosError, AxiosInstance, AxiosRequestConfig, Method } from 'axios';
import { ApiError } from '@yc/contracts';
import { getRequestContext, Headers } from '@yc/observability';
import { signServiceToken } from './tokens';

/**
 * Sync REST client for service-to-service calls (design Section 6.1):
 * - timeout 2 s
 * - retry GET only, max 2 times, with backoff
 * - simple circuit breaker per target
 * - sends a service token (audience = target) and the correlation ID
 */
export interface InternalClientOptions {
  caller: string;
  target: string;
  baseUrl: string;
  secret: string;
  timeoutMs?: number;
  retries?: number;
}

interface BreakerState {
  failures: number;
  openUntil: number;
}

const BREAKER_THRESHOLD = 5;
const BREAKER_OPEN_MS = 10_000;

export class InternalClient {
  private readonly http: AxiosInstance;
  private readonly breaker: BreakerState = { failures: 0, openUntil: 0 };

  constructor(private readonly opts: InternalClientOptions) {
    this.http = axios.create({ baseURL: opts.baseUrl, timeout: opts.timeoutMs ?? 2000 });
  }

  get<T = any>(path: string, config: AxiosRequestConfig = {}): Promise<T> {
    return this.request<T>('GET', path, undefined, config);
  }
  post<T = any>(path: string, body?: unknown, config: AxiosRequestConfig = {}): Promise<T> {
    return this.request<T>('POST', path, body, config);
  }
  patch<T = any>(path: string, body?: unknown, config: AxiosRequestConfig = {}): Promise<T> {
    return this.request<T>('PATCH', path, body, config);
  }
  put<T = any>(path: string, body?: unknown, config: AxiosRequestConfig = {}): Promise<T> {
    return this.request<T>('PUT', path, body, config);
  }
  delete<T = any>(path: string, config: AxiosRequestConfig = {}): Promise<T> {
    return this.request<T>('DELETE', path, undefined, config);
  }

  /**
   * Returns the `data` field of the success envelope when present.
   * Upstream errors in the design format are re-thrown as ApiError with the same status/code.
   */
  async request<T>(method: Method, path: string, body?: unknown, config: AxiosRequestConfig = {}): Promise<T> {
    if (Date.now() < this.breaker.openUntil) {
      throw ApiError.unavailable(`${this.opts.target} is temporarily unavailable (circuit open)`, 'DEPENDENCY_UNAVAILABLE');
    }
    const maxRetries = method === 'GET' ? this.opts.retries ?? 2 : 0;
    let attempt = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      try {
        const ctx = getRequestContext();
        const res = await this.http.request({
          ...config,
          method,
          url: path,
          data: body,
          headers: {
            ...(config.headers ?? {}),
            Authorization: `Bearer ${signServiceToken(this.opts.caller, this.opts.target, this.opts.secret)}`,
            ...(ctx ? { [Headers.CORRELATION_ID]: ctx.correlationId, [Headers.REQUEST_ID]: ctx.requestId } : {}),
          },
        });
        this.breaker.failures = 0;
        const payload = res.data;
        return (payload && typeof payload === 'object' && 'data' in payload ? payload.data : payload) as T;
      } catch (err) {
        const ax = err as AxiosError<any>;
        const status = ax.response?.status;
        // 4xx are business answers, not failures of the dependency.
        if (status && status < 500) {
          const e = ax.response?.data?.error;
          throw new ApiError(status, e?.code ?? 'UPSTREAM_ERROR', e?.message ?? `${this.opts.target} returned ${status}`, e?.details);
        }
        if (attempt < maxRetries) {
          attempt += 1;
          await new Promise((r) => setTimeout(r, 200 * 4 ** (attempt - 1)));
          continue;
        }
        this.breaker.failures += 1;
        if (this.breaker.failures >= BREAKER_THRESHOLD) {
          this.breaker.openUntil = Date.now() + BREAKER_OPEN_MS;
          this.breaker.failures = 0;
        }
        throw ApiError.unavailable(`${this.opts.target} call failed: ${ax.message}`, 'DEPENDENCY_UNAVAILABLE');
      }
    }
  }
}
