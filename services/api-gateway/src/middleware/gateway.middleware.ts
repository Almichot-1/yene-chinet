import { Injectable, NestMiddleware } from '@nestjs/common';
import { IncomingMessage } from 'http';
import { createProxyMiddleware, RequestHandler } from 'http-proxy-middleware';
import Redis from 'ioredis';
import { AuthUser, InternalClient, extractBearer, verifyAccessToken } from '@yc/auth-kit';
import { SERVICES, ServiceName, serviceUrl } from '@yc/config';
import { ApiError, toErrorBody } from '@yc/contracts';
import { Headers, createLogger, getRequestContext } from '@yc/observability';
import { config, jwtPublicKey } from '../config';
import { isPublicRoute, rateLimitBucket, resolveRoute } from '../routing/route-table';
import { RateLimiter } from './rate-limiter';

export const logger = createLogger({ service: config.SERVICE_NAME });

const PREFIX = '/api/v1';
const STRIP_HEADERS = [Headers.USER_ID, Headers.USER_ROLE, Headers.ORG_ID];

/**
 * The gateway pipeline (design 5.1):
 * size limit -> block /internal -> route -> JWT check -> rate limit ->
 * account still active (Identity, cached 60 s) -> trusted headers -> proxy.
 */
@Injectable()
export class GatewayMiddleware implements NestMiddleware {
  private readonly proxies = new Map<ServiceName, RequestHandler>();
  private readonly redis: Redis | null;
  private readonly limiter: RateLimiter;
  private readonly publicKey = jwtPublicKey();
  private readonly identity = new InternalClient({
    caller: config.SERVICE_NAME,
    target: 'identity-service',
    baseUrl: serviceUrl('identity-service'),
    secret: config.INTERNAL_SERVICE_SECRET,
    timeoutMs: 1500,
    retries: 0,
  });
  private readonly localValidateCache = new Map<string, { active: boolean; until: number }>();

  constructor() {
    this.redis = new Redis(config.REDIS_URL, { lazyConnect: false, maxRetriesPerRequest: 1, enableOfflineQueue: false });
    this.redis.on('error', () => undefined);
    this.limiter = new RateLimiter(this.redis, config.RATE_LIMIT_WINDOW_SECONDS);
    for (const name of Object.keys(SERVICES) as ServiceName[]) {
      if (name === 'api-gateway' || name === 'realtime-gateway') continue;
      this.proxies.set(
        name,
        createProxyMiddleware({
          target: serviceUrl(name),
          changeOrigin: true,
          proxyTimeout: config.PROXY_TIMEOUT_MS,
          pathRewrite: (path) => path.replace(/^\/api\/v1/, '') || '/',
          on: {
            error: (err, _req, res: any) => {
              logger.error({ service: name, err: (err as Error).message }, 'Upstream error');
              if (res && !res.headersSent && typeof res.status === 'function') {
                const { status, body } = toErrorBody(ApiError.unavailable(`${name} is unavailable`, 'UPSTREAM_UNAVAILABLE'), getRequestContext()?.requestId);
                res.status(status).json(body);
              }
            },
          },
        }),
      );
    }
  }

  getRedis(): Redis | null {
    return this.redis;
  }

  async use(req: any, res: any, next: (err?: unknown) => void): Promise<void> {
    try {
      const originalUrl: string = req.originalUrl ?? req.url;
      const pathOnly = originalUrl.split('?')[0];
      if (!pathOnly.startsWith(PREFIX + '/') && pathOnly !== PREFIX) {
        throw ApiError.notFound('Route not found', 'ROUTE_NOT_FOUND');
      }
      const path = pathOnly.slice(PREFIX.length) || '/';
      const method = String(req.method).toUpperCase();

      const length = Number(req.headers['content-length'] ?? 0);
      if (length > config.MAX_BODY_BYTES) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');

      // Internal routes are never exposed (design 8.2, 9.2 A01).
      if (/^\/internal(\/|$)/.test(path) || /\/internal\//.test(path)) throw ApiError.notFound('Route not found', 'ROUTE_NOT_FOUND');

      const route = resolveRoute(path, method);
      if (!route) throw ApiError.notFound('Route not found', 'ROUTE_NOT_FOUND');

      // Never trust identity headers from the client.
      for (const h of STRIP_HEADERS) delete req.headers[h];

      let user: AuthUser | null = null;
      const token = extractBearer(req.headers.authorization);
      const isPublic = isPublicRoute(path, method);
      if (token && this.publicKey) {
        try {
          user = verifyAccessToken(token, this.publicKey, config.JWT_ISSUER);
        } catch (err: any) {
          if (!isPublic) {
            throw ApiError.unauthorized(
              err?.name === 'TokenExpiredError' ? 'Access token expired' : 'Invalid access token',
              err?.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
            );
          }
        }
      } else if (!isPublic) {
        if (!this.publicKey) throw ApiError.unavailable('JWT public key is not configured', 'AUTH_NOT_CONFIGURED');
        throw ApiError.unauthorized('Authorization header with Bearer token is required');
      }

      const bucket = rateLimitBucket(path);
      const limit = bucket === 'auth' ? config.RATE_LIMIT_AUTH : bucket === 'payments' ? config.RATE_LIMIT_PAYMENTS : config.RATE_LIMIT_DEFAULT;
      const subject = user ? `u:${user.id}` : `ip:${req.ip}`;
      const rl = await this.limiter.hit(`${bucket}:${subject}`, limit);
      res.setHeader('X-RateLimit-Limit', String(limit));
      res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.resetSeconds));
        throw ApiError.tooMany();
      }

      if (user) {
        const active = await this.isActive(user.id);
        if (!active) throw ApiError.unauthorized('Account is not active', 'ACCOUNT_INACTIVE');
        req.headers[Headers.USER_ID] = user.id;
        req.headers[Headers.USER_ROLE] = user.role;
        if (user.orgId) req.headers[Headers.ORG_ID] = user.orgId;
      }

      const ctx = getRequestContext();
      if (ctx) {
        req.headers[Headers.REQUEST_ID] = ctx.requestId;
        req.headers[Headers.CORRELATION_ID] = ctx.correlationId;
      }
      // Nest mounts middleware with a wildcard, so Express rewrote req.url to the
      // remainder ("/"). Restore the full URL; pathRewrite then strips /api/v1.
      req.url = originalUrl;
      const proxy = this.proxies.get(route.service)!;
      return proxy(req as IncomingMessage as any, res, next) as unknown as void;
    } catch (err) {
      const { status, body } = toErrorBody(err, getRequestContext()?.requestId);
      res.status(status).json(body);
    }
  }

  /** GET /internal/users/:id/validate on Identity, cached 60 s in Redis (design 5.3). Fails open on outage. */
  private async isActive(userId: string): Promise<boolean> {
    const key = `gw:user-active:${userId}`;
    const local = this.localValidateCache.get(userId);
    if (local && local.until > Date.now()) return local.active;
    try {
      if (this.redis?.status === 'ready') {
        const cached = await this.redis.get(key);
        if (cached !== null) return cached === '1';
      }
    } catch {
      /* ignore */
    }
    try {
      const r = await this.identity.get<{ active: boolean }>(`/internal/users/${userId}/validate`);
      const active = !!r?.active;
      this.localValidateCache.set(userId, { active, until: Date.now() + config.USER_VALIDATE_CACHE_SECONDS * 1000 });
      if (this.localValidateCache.size > 20_000) this.localValidateCache.clear();
      if (this.redis?.status === 'ready') {
        await this.redis.set(key, active ? '1' : '0', 'EX', config.USER_VALIDATE_CACHE_SECONDS).catch(() => undefined);
      }
      return active;
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'Identity validate unavailable — relying on JWT only');
      return true;
    }
  }
}
