import { of, throwError, lastValueFrom, firstValueFrom } from 'rxjs';
import { IdempotencyInterceptor, IdempotencyStore, StoredIdempotentResponse } from '../src/idempotency';

function memoryStore(): IdempotencyStore & { rows: Map<string, StoredIdempotentResponse> } {
  const rows = new Map<string, StoredIdempotentResponse>();
  const k = (a: string, b: string) => `${a}|${b}`;
  return {
    rows,
    async find(key, scope) { return rows.get(k(key, scope)) ?? null; },
    async reserve(key, scope, requestHash) { if (rows.has(k(key, scope))) return false; rows.set(k(key, scope), { requestHash, statusCode: 0, body: null }); return true; },
    async complete(key, scope, v) { rows.set(k(key, scope), v); },
    async release(key, scope) { if (rows.get(k(key, scope))?.statusCode === 0) rows.delete(k(key, scope)); },
  };
}

function ctx(key = 'k1', body: any = { a: 1 }) {
  const res: any = { statusCode: 201, status(c: number) { this.statusCode = c; return this; }, setHeader: jest.fn() };
  const req = { method: 'POST', route: { path: '/orders' }, path: '/orders', params: {}, body, user: { id: 'u1' }, headers: { 'idempotency-key': key } };
  return { switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }), getHandler: () => null, getClass: () => null } as any;
}

describe('IdempotencyInterceptor (reserve-then-run)', () => {
  const reflector: any = { getAllAndOverride: () => ({ required: true }) };

  it('runs the handler once and replays the stored response', async () => {
    const store = memoryStore();
    const i = new IdempotencyInterceptor(reflector, store);
    let calls = 0;
    const handler = { handle: () => { calls += 1; return of({ id: 'order-1' }); } };
    expect(await lastValueFrom(await i.intercept(ctx(), handler))).toEqual({ id: 'order-1' });
    expect(await lastValueFrom(await i.intercept(ctx(), handler))).toEqual({ id: 'order-1' });
    expect(calls).toBe(1);
  });

  it('a duplicate that arrives while the first is in flight does not run the handler', async () => {
    const store = memoryStore();
    const i = new IdempotencyInterceptor(reflector, store);
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = { handle: () => { calls += 1; return new (require('rxjs').Observable)((sub: any) => { gate.then(() => { sub.next({ id: 'o1' }); sub.complete(); }); }); } };
    const first = lastValueFrom(i.intercept(ctx(), slow));
    await new Promise((r) => setTimeout(r, 5));
    await expect(firstValueFrom(i.intercept(ctx(), slow))).rejects.toMatchObject({ status: 409, code: 'IDEMPOTENCY_IN_PROGRESS' });
    release();
    expect(await first).toEqual({ id: 'o1' });
    expect(calls).toBe(1);
  });

  it('releases the key when the handler fails so the client can retry', async () => {
    const store = memoryStore();
    const i = new IdempotencyInterceptor(reflector, store);
    await expect(lastValueFrom(i.intercept(ctx(), { handle: () => throwError(() => new Error('boom')) }))).rejects.toThrow('boom');
    expect(store.rows.size).toBe(0);
    expect(await lastValueFrom(i.intercept(ctx(), { handle: () => of({ ok: true }) }))).toEqual({ ok: true });
  });

  it('rejects the same key with a different body', async () => {
    const store = memoryStore();
    const i = new IdempotencyInterceptor(reflector, store);
    await lastValueFrom(i.intercept(ctx('k2', { a: 1 }), { handle: () => of({}) }));
    await expect(firstValueFrom(i.intercept(ctx('k2', { a: 2 }), { handle: () => of({}) }))).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
  });
});
