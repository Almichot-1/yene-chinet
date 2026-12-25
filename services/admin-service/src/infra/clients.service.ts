import { Injectable } from '@nestjs/common';
import axios, { AxiosError } from 'axios';
import { InternalClient, signServiceToken } from '@yc/auth-kit';
import { ServiceName, serviceUrl } from '@yc/config';
import { ApiError } from '@yc/contracts';
import { getRequestContext, Headers } from '@yc/observability';
import { config } from '../config';

/**
 * Sync REST clients to the owning services (design 5.12: "The Admin and Trust
 * Service does not own domain data. It calls the owning service").
 * - `internal(...)` uses a service token on /internal/* routes.
 * - `asUser(...)` forwards the admin's own access token to the owner's /admin/* route,
 *   so the owner applies its own role checks.
 */
@Injectable()
export class ClientsService {
  private readonly cache = new Map<ServiceName, InternalClient>();

  internal(target: ServiceName): InternalClient {
    let c = this.cache.get(target);
    if (!c) {
      c = new InternalClient({ caller: config.SERVICE_NAME, target, baseUrl: serviceUrl(target), secret: config.INTERNAL_SERVICE_SECRET });
      this.cache.set(target, c);
    }
    return c;
  }

  /** GET/POST on another service's admin route with the caller's bearer token. Returns the full body. */
  async asUser<T = any>(
    target: ServiceName,
    method: 'GET' | 'POST',
    path: string,
    authorization: string | undefined,
    opts: { params?: Record<string, unknown>; body?: unknown; timeoutMs?: number } = {},
  ): Promise<T> {
    if (!authorization) throw ApiError.unauthorized();
    const ctx = getRequestContext();
    try {
      const res = await axios.request({
        baseURL: serviceUrl(target),
        url: path,
        method,
        params: opts.params,
        data: opts.body,
        timeout: opts.timeoutMs ?? 10_000,
        headers: {
          Authorization: authorization,
          ...(ctx ? { [Headers.CORRELATION_ID]: ctx.correlationId, [Headers.REQUEST_ID]: ctx.requestId } : {}),
        },
      });
      return res.data as T;
    } catch (err) {
      const ax = err as AxiosError<any>;
      const status = ax.response?.status;
      if (status && status < 500) {
        const e = ax.response?.data?.error;
        throw new ApiError(status, e?.code ?? 'UPSTREAM_ERROR', e?.message ?? `${target} returned ${status}`, e?.details);
      }
      throw ApiError.unavailable(`${target} call failed: ${ax.message}`, 'DEPENDENCY_UNAVAILABLE');
    }
  }

  /** GET on another service's /internal/* route returning the FULL body (keeps `meta` of paged lists). */
  async internalFull<T = any>(target: ServiceName, path: string, params?: Record<string, unknown>): Promise<T> {
    const token = signServiceToken(config.SERVICE_NAME, target, config.INTERNAL_SERVICE_SECRET);
    return this.asUser<T>(target, 'GET', path, `Bearer ${token}`, { params });
  }

  /** Runs a call and returns `fallback` on any error (fail soft for dashboards). */
  async soft<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await fn();
    } catch {
      return fallback;
    }
  }
}
