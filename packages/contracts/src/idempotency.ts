import { createHash } from 'crypto';
import {
  CallHandler,
  ExecutionContext,
  Inject,
  Injectable,
  NestInterceptor,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, catchError, concatMap, from, map, of, switchMap, throwError } from 'rxjs';
import { ApiError } from './errors';

/**
 * Idempotency-Key support (design Sections 3.3 P5, 6.4, 8.1).
 * A POST that creates money or state is marked with @Idempotent().
 * The first response for (key, scope, user) is stored and replayed for repeats.
 * A repeat with a different request body returns 409.
 */
export interface StoredIdempotentResponse {
  requestHash: string;
  /** 0 while the first request is still running (reservation). */
  statusCode: number;
  body: unknown;
}

/**
 * The key is reserved BEFORE the handler runs, so a duplicate that arrives while the
 * first request is still in flight cannot run the handler a second time.
 */
export interface IdempotencyStore {
  find(key: string, scope: string): Promise<StoredIdempotentResponse | null>;
  /** Inserts a placeholder; false when another request already holds the key. */
  reserve(key: string, scope: string, requestHash: string): Promise<boolean>;
  /** Stores the final response of the request that holds the reservation. */
  complete(key: string, scope: string, value: StoredIdempotentResponse): Promise<void>;
  /** Drops the reservation after a failed request so the client can retry. */
  release(key: string, scope: string): Promise<void>;
}

export const IDEMPOTENCY_STORE = Symbol('IDEMPOTENCY_STORE');
export const IDEMPOTENT_META = 'yc:idempotent';

export interface IdempotentOptions {
  /** When true (default) a missing header is a 400. */
  required?: boolean;
}

export const Idempotent = (opts: IdempotentOptions = {}) =>
  SetMetadata(IDEMPOTENT_META, { required: opts.required ?? true });

export const hashRequest = (body: unknown): string =>
  createHash('sha256').update(JSON.stringify(body ?? {})).digest('hex');

/** Placeholder older than this is treated as abandoned (crashed request) and can be retaken. */
const STALE_RESERVATION_MS = 2 * 60 * 1000;

/**
 * Prisma-backed store. Expects a model `IdempotencyKey` with columns
 * key, scope, requestHash, statusCode, responseBody (Json), createdAt,
 * and @@id or @@unique([key, scope]).
 */
export function prismaIdempotencyStore(delegate: any): IdempotencyStore {
  const where = (key: string, scope: string) => ({ key_scope: { key, scope } });
  return {
    async find(key, scope) {
      const row = await delegate.findUnique({ where: where(key, scope) });
      if (!row) return null;
      if (row.statusCode === 0 && row.createdAt && Date.now() - new Date(row.createdAt).getTime() > STALE_RESERVATION_MS) {
        await delegate.deleteMany({ where: { key, scope, statusCode: 0 } });
        return null;
      }
      return { requestHash: row.requestHash, statusCode: row.statusCode, body: row.responseBody };
    },
    async reserve(key, scope, requestHash) {
      try {
        await delegate.create({ data: { key, scope, requestHash, statusCode: 0, responseBody: {} } });
        return true;
      } catch (err: any) {
        if (err?.code === 'P2002') return false;
        throw err;
      }
    },
    async complete(key, scope, value) {
      await delegate.update({
        where: where(key, scope),
        data: { requestHash: value.requestHash, statusCode: value.statusCode, responseBody: (value.body ?? {}) as any },
      });
    },
    async release(key, scope) {
      await delegate.deleteMany({ where: { key, scope, statusCode: 0 } });
    },
  };
}

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    @Inject(IDEMPOTENCY_STORE) private readonly store: IdempotencyStore,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const meta = this.reflector.getAllAndOverride<{ required: boolean } | undefined>(IDEMPOTENT_META, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!meta) return next.handle();

    const req = context.switchToHttp().getRequest();
    const res = context.switchToHttp().getResponse();
    const key = (req.headers['idempotency-key'] as string | undefined)?.trim();
    if (!key) {
      if (meta.required) {
        throw ApiError.badRequest('Idempotency-Key header is required', undefined, 'IDEMPOTENCY_KEY_REQUIRED');
      }
      return next.handle();
    }
    if (key.length > 200) throw ApiError.badRequest('Idempotency-Key is too long', undefined, 'IDEMPOTENCY_KEY_INVALID');

    const scope = `${req.method} ${req.route?.path ?? req.path} ${req.user?.id ?? 'anon'}`;
    const requestHash = hashRequest({ params: req.params, body: req.body });

    const replay = (existing: StoredIdempotentResponse): Observable<unknown> => {
      if (existing.requestHash !== requestHash) {
        throw ApiError.conflict('Idempotency-Key was already used with a different request', 'IDEMPOTENCY_KEY_REUSED');
      }
      if (existing.statusCode === 0) {
        throw ApiError.conflict('A request with this Idempotency-Key is still being processed; retry shortly', 'IDEMPOTENCY_IN_PROGRESS');
      }
      res.status(existing.statusCode);
      res.setHeader('Idempotent-Replayed', 'true');
      return of(existing.body);
    };

    return from(
      (async () => {
        const existing = await this.store.find(key, scope);
        if (existing) return { existing };
        if (await this.store.reserve(key, scope, requestHash)) return { existing: null };
        const winner = await this.store.find(key, scope);
        return { existing: winner ?? { requestHash, statusCode: 0, body: null } };
      })(),
    ).pipe(
      switchMap(({ existing }) => {
        if (existing) return replay(existing);
        return next.handle().pipe(
          concatMap((body) =>
            from(this.store.complete(key, scope, { requestHash, statusCode: res.statusCode ?? 200, body })).pipe(map(() => body)),
          ),
          catchError((err) => from(this.store.release(key, scope).catch(() => undefined)).pipe(switchMap(() => throwError(() => err)))),
        );
      }),
    );
  }
}
