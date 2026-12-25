import { Outbox } from '@yc/kafka-kit';
import { OrderService, matchingRequestedPayload } from '../../src/modules/order/order.service';
import { OrderTransitions } from '../../src/modules/order/order-transitions';
import { baseOrder, fakeDb } from './fake-db';

function svc(order: any, extra: any = {}) {
  const db = fakeDb([order]);
  const outbox = new Outbox('order-service');
  const payment = { post: jest.fn(async () => ({ paymentId: 'p9', checkoutUrl: 'https://checkout.chapa.co/x', txRef: 'yc-o1-abc', status: 'PENDING' })) };
  const clients = { payment, identity: { get: jest.fn(async () => ({ fullName: 'A B', email: null, phone: '+251911' })) }, trip: { post: jest.fn(async () => ({})) }, ...extra } as any;
  const timers = { schedule: jest.fn(async () => undefined) } as any;
  const s = new OrderService(db, {} as any, {} as any, new OrderTransitions(outbox), timers, clients, {} as any, { generateInBackground: jest.fn() } as any, outbox);
  return { s, db, clients, timers };
}
const customer = { id: 'c1', role: 'CUSTOMER', orgId: null, jti: 'j' } as any;

describe('OrderService cancel (design 5.7)', () => {
  it('free cancel before payment publishes order.cancelled without refund', async () => {
    const { s, db } = svc(baseOrder({ status: 'QUOTED' }));
    await s.cancel('o1', { role: 'CUSTOMER', id: 'c1', user: customer }, null);
    expect(db.orders.get('o1').status).toBe('CANCELLED');
    expect(db.outbox.map((x: any) => x.eventType)).toEqual(['order.cancelled']);
    expect(db.outbox[0].payload.payload.refundNeeded).toBe(false);
  });
  it('cancel while SEARCHING (paid) -> REFUND_PENDING with refund events', async () => {
    const { s, db } = svc(baseOrder({ status: 'SEARCHING', paid: true, paymentId: 'p1' }));
    await s.cancel('o1', { role: 'CUSTOMER', id: 'c1', user: customer }, null);
    expect(db.orders.get('o1').status).toBe('REFUND_PENDING');
    expect(db.outbox.map((x: any) => x.eventType)).toEqual(['order.cancelled', 'order.refund_requested']);
    expect(db.outbox[0].payload.payload).toMatchObject({ paid: true, refundNeeded: true });
  });
  it('requires a reason after ASSIGNED', async () => {
    const { s } = svc(baseOrder({ status: 'ASSIGNED', paid: true }));
    await expect(s.cancel('o1', { role: 'CUSTOMER', id: 'c1', user: customer }, null)).rejects.toMatchObject({ status: 422, code: 'REASON_REQUIRED' });
  });
  it('after pickup a cancel must become a dispute', async () => {
    const { s } = svc(baseOrder({ status: 'IN_TRANSIT' }));
    await expect(s.cancel('o1', { role: 'CUSTOMER', id: 'c1', user: customer }, 'x')).rejects.toMatchObject({ status: 422, code: 'USE_DISPUTE' });
  });
  it('another customer cannot cancel (404, no information leak)', async () => {
    const { s } = svc(baseOrder({ status: 'QUOTED' }));
    await expect(s.cancel('o1', { role: 'CUSTOMER', id: 'c2', user: { ...customer, id: 'c2' } }, null)).rejects.toMatchObject({ status: 404 });
  });
});

describe('OrderService access and checkout', () => {
  it('owner, assigned driver, admin and org fleet owner may read; others get 404', () => {
    const { s } = svc(baseOrder());
    const o: any = baseOrder({ driverId: 'd1', orgId: 'g1' });
    expect(() => s.assertCanRead(o, customer)).not.toThrow();
    expect(() => s.assertCanRead(o, { id: 'd1', role: 'DRIVER' } as any)).not.toThrow();
    expect(() => s.assertCanRead(o, { id: 'a', role: 'ADMIN' } as any)).not.toThrow();
    expect(() => s.assertCanRead(o, { id: 'f', role: 'FLEET_OWNER', orgId: 'g1' } as any)).not.toThrow();
    expect(() => s.assertCanRead(o, { id: 'f', role: 'FLEET_OWNER', orgId: 'g2' } as any)).toThrow();
    expect(() => s.assertCanRead(o, { id: 'x', role: 'CUSTOMER' } as any)).toThrow();
  });

  it('checkout calls Payment with the snapshot amounts and moves to AWAITING_PAYMENT', async () => {
    const { s, db, clients, timers } = svc(baseOrder({ status: 'QUOTED', roundingSantim: 0 }));
    jest.spyOn(s, 'load').mockResolvedValue({ ...db.orders.get('o1'), items: [], photos: [], snapshots: [] });
    const r = await s.checkout('o1', customer, 'key-1');
    expect(r).toMatchObject({ paymentId: 'p9', checkoutUrl: 'https://checkout.chapa.co/x' });
    expect(clients.payment.post).toHaveBeenCalledWith(
      '/internal/payments/checkout',
      expect.objectContaining({ orderId: 'o1', amountSantim: 174000, subtotalSantim: 145000, vatSantim: 21750, platformFeeSantim: 7250 }),
      expect.objectContaining({ headers: { 'Idempotency-Key': 'order-checkout:o1:key-1' } }),
    );
    expect(db.orders.get('o1')).toMatchObject({ status: 'AWAITING_PAYMENT', paymentId: 'p9' });
    expect(timers.schedule).toHaveBeenCalledWith('unpaid-expiry', 'o1', expect.any(Date));
  });

  it('checkout is refused after the order is paid', async () => {
    const { s, db } = svc(baseOrder({ status: 'SEARCHING' }));
    jest.spyOn(s, 'load').mockResolvedValue({ ...db.orders.get('o1') });
    await expect(s.checkout('o1', customer, 'k')).rejects.toMatchObject({ status: 409 });
  });

  it('matching request payload carries the fleet preferred driver', () => {
    expect(matchingRequestedPayload(baseOrder({ preferredDriverId: 'd7' }) as any).preferredDriverId).toBe('d7');
  });

  it('statusFilter understands active, single and comma lists', () => {
    const { s } = svc(baseOrder());
    expect(s.statusFilter('active').in).toContain('SEARCHING');
    expect(s.statusFilter('delivered')).toBe('DELIVERED');
    expect(s.statusFilter('DELIVERED,COMPLETED')).toEqual({ in: ['DELIVERED', 'COMPLETED'] });
  });
});

describe('OrderTransitions guard', () => {
  it('refuses events not declared for the transition', async () => {
    const db = fakeDb([baseOrder({ status: 'SEARCHING' })]);
    const t = new OrderTransitions(new Outbox('order-service'));
    await expect(
      t.apply(db, { id: 'o1', status: 'SEARCHING' } as any, 'NO_DRIVER', { role: 'SYSTEM' }, { events: [{ type: 'order.completed', payload: {} as any }] }),
    ).rejects.toThrow(/not declared/);
  });
  it('detects a concurrent state change (optimistic lock)', async () => {
    const db = fakeDb([baseOrder({ status: 'ASSIGNED' })]);
    const t = new OrderTransitions(new Outbox('order-service'));
    await expect(t.apply(db, { id: 'o1', status: 'SEARCHING' } as any, 'ASSIGNED', { role: 'SYSTEM' })).rejects.toMatchObject({ code: 'ORDER_STATE_CHANGED' });
  });
});
