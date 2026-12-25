import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { OrderStatus } from '@yc/contracts';
import { TRANSITIONS, TERMINAL_STATUSES, assertTransition, canTransition, decideCancel, findTransition, nextStatuses } from '../../src/modules/order/order-state.machine';

const S = OrderStatus;

describe('order state machine (design 7.2)', () => {
  it('covers every edge drawn in the design diagram', () => {
    const edges: Array<[string, string]> = [
      ['DRAFT', 'QUOTED'], ['QUOTED', 'AWAITING_PAYMENT'], ['AWAITING_PAYMENT', 'SEARCHING'], ['AWAITING_PAYMENT', 'CANCELLED'],
      ['SEARCHING', 'SEARCHING'], ['SEARCHING', 'ASSIGNED'], ['ASSIGNED', 'SEARCHING'], ['SEARCHING', 'NO_DRIVER'],
      ['NO_DRIVER', 'SEARCHING'], ['NO_DRIVER', 'REFUND_PENDING'], ['ASSIGNED', 'PICKED_UP'], ['ASSIGNED', 'DISPUTED'],
      ['PICKED_UP', 'IN_TRANSIT'], ['IN_TRANSIT', 'DELIVERED'], ['IN_TRANSIT', 'DISPUTED'], ['DELIVERED', 'DISPUTED'],
      ['DELIVERED', 'COMPLETED'], ['DISPUTED', 'COMPLETED'], ['DISPUTED', 'REFUND_PENDING'], ['REFUND_PENDING', 'REFUNDED'],
    ];
    for (const [from, to] of edges) expect(findTransition(from, to)).toBeDefined();
  });

  it('matches the transcribed diagram file when present', () => {
    const file = join(__dirname, '../../../../docs/microservices/diagrams/06-order-lifecycle.mmd');
    if (!existsSync(file)) return;
    const edges = readFileSync(file, 'utf8')
      .split('\n')
      .map((l) => l.match(/^\s*([A-Z_]+)\s*-->\s*([A-Z_]+)/))
      .filter((m): m is RegExpMatchArray => !!m);
    expect(edges.length).toBeGreaterThan(10);
    for (const m of edges) expect(findTransition(m[1], m[2])).toBeDefined();
  });

  it('has DISPUTED reachable from ASSIGNED, PICKED_UP, IN_TRANSIT and DELIVERED', () => {
    for (const from of [S.ASSIGNED, S.PICKED_UP, S.IN_TRANSIT, S.DELIVERED]) expect(canTransition(from, S.DISPUTED, 'SYSTEM')).toBe(true);
  });

  it('allows every listed transition for its actors', () => {
    for (const t of TRANSITIONS) for (const a of t.actors) expect(() => assertTransition(t.from, t.to, a)).not.toThrow();
  });

  it('uses only the 14 design status values', () => {
    const values = new Set(Object.values(S));
    for (const t of TRANSITIONS) {
      expect(values.has(t.from)).toBe(true);
      expect(values.has(t.to)).toBe(true);
    }
  });

  it('terminal states have no way out', () => {
    for (const s of TERMINAL_STATUSES) expect(nextStatuses(s)).toEqual([]);
  });

  it.each([
    ['DRAFT', 'ASSIGNED'], ['QUOTED', 'SEARCHING'], ['SEARCHING', 'DELIVERED'], ['PICKED_UP', 'CANCELLED'],
    ['DELIVERED', 'REFUND_PENDING'], ['COMPLETED', 'DISPUTED'], ['REFUNDED', 'SEARCHING'], ['CANCELLED', 'QUOTED'],
    ['NO_DRIVER', 'ASSIGNED'], ['IN_TRANSIT', 'COMPLETED'],
  ])('rejects %s -> %s with 409 INVALID_ORDER_STATE', (from, to) => {
    expect(() => assertTransition(from, to, 'SYSTEM')).toThrow(expect.objectContaining({ status: 409, code: 'INVALID_ORDER_STATE' }));
  });

  it('enforces who may trigger a move (403)', () => {
    expect(() => assertTransition(S.SEARCHING, S.ASSIGNED, 'CUSTOMER')).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => assertTransition(S.AWAITING_PAYMENT, S.SEARCHING, 'CUSTOMER')).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => assertTransition(S.QUOTED, S.AWAITING_PAYMENT, 'ADMIN')).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => assertTransition(S.DISPUTED, S.COMPLETED, 'CUSTOMER')).toThrow(expect.objectContaining({ status: 403 }));
  });

  it('declares the events each transition produces', () => {
    expect(findTransition(S.AWAITING_PAYMENT, S.SEARCHING)?.events).toEqual(['order.matching_requested']);
    expect(findTransition(S.SEARCHING, S.ASSIGNED)?.events).toEqual(['order.assigned']);
    expect(findTransition(S.ASSIGNED, S.PICKED_UP)?.events).toEqual(['order.picked_up']);
    expect(findTransition(S.IN_TRANSIT, S.DELIVERED)?.events).toEqual(['order.delivered']);
    expect(findTransition(S.DELIVERED, S.COMPLETED)?.events).toEqual(['order.completed']);
    expect(findTransition(S.SEARCHING, S.REFUND_PENDING)?.events).toEqual(['order.cancelled', 'order.refund_requested']);
  });
});

describe('cancel rules (design 5.7)', () => {
  it('free cancel before payment', () => {
    for (const s of [S.DRAFT, S.QUOTED, S.AWAITING_PAYMENT]) expect(decideCancel(s)).toMatchObject({ kind: 'cancel', to: 'CANCELLED', refundNeeded: false });
  });
  it('refund when paid; reason required only after ASSIGNED', () => {
    expect(decideCancel(S.SEARCHING)).toMatchObject({ kind: 'refund', reasonRequired: false });
    expect(decideCancel(S.NO_DRIVER)).toMatchObject({ kind: 'refund', reasonRequired: false });
    expect(decideCancel(S.ASSIGNED)).toMatchObject({ kind: 'refund', to: 'REFUND_PENDING', reasonRequired: true });
  });
  it('after pickup a cancel becomes a dispute', () => {
    for (const s of [S.PICKED_UP, S.IN_TRANSIT, S.DELIVERED, S.DISPUTED]) expect(decideCancel(s).kind).toBe('use_dispute');
  });
  it('terminal orders cannot be cancelled', () => {
    for (const s of [S.COMPLETED, S.REFUNDED, S.CANCELLED, S.REFUND_PENDING]) expect(decideCancel(s).kind).toBe('invalid');
  });
});
