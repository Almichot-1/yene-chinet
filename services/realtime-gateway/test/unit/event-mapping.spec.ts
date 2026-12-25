import { createEnvelope } from '@yc/events';
import { isBridged, mapEvent, orderStatusFor, tripStatusFor } from '../../src/realtime/event-mapping';

const env = (type: any, payload: any) => createEnvelope(type, payload, { producer: 't', aggregateId: 'x', aggregateType: 'x' }) as any;

describe('event → socket mapping (design 5.2, 8.3)', () => {
  it('order events push order.status to the order and customer rooms', () => {
    const m = mapEvent(env('order.matching_requested', { orderId: 'o1', pickup: { lat: 1, lng: 2 }, customerId: 'c1' }));
    expect(m).toEqual([expect.objectContaining({ rooms: ['order:o1', 'user:c1'], event: 'order.status', payload: expect.objectContaining({ orderId: 'o1', status: 'SEARCHING' }) })]);
  });
  it('uses the known customer when the event does not carry it', () => {
    const m = mapEvent(env('order.delivered', { orderId: 'o1', tripId: 't1', at: 'x' }), { customerId: 'c9' });
    expect(m[0].rooms).toEqual(['order:o1', 'user:c9']);
    expect(m[0].payload.status).toBe('DELIVERED');
  });
  it('order.created also goes to dispatch', () => {
    const m = mapEvent(env('order.created', { orderId: 'o1', customerId: 'c1', totalSantim: 100 }));
    expect(m.map((x) => x.event)).toEqual(['order.status', 'order.created']);
    expect(m[1].rooms).toEqual(['dispatch']);
  });
  it('order.assigned sends trip.assigned to the driver', () => {
    const m = mapEvent(env('order.assigned', { orderId: 'o1', driverId: 'd1', tripId: 't1' }), { pickup: { lat: 1 }, dropoff: { lat: 2 } });
    const ta = m.find((x) => x.event === 'trip.assigned')!;
    expect(ta.rooms).toEqual(['driver:d1']);
    expect(ta.payload).toMatchObject({ tripId: 't1', orderId: 'o1', pickup: { lat: 1 } });
  });
  it('offer_created → offer.new with a dedupe key', () => {
    const m = mapEvent(env('matching.offer_created', { offerId: 'f1', orderId: 'o1', driverId: 'd1', expiresAt: 'e', priceSantim: 5 }));
    expect(m[0]).toMatchObject({ rooms: ['driver:d1'], event: 'offer.new', dedupeKey: 'offer:f1' });
  });
  it('cancelled with refund shows REFUND_PENDING', () => {
    expect(orderStatusFor(env('order.cancelled', { orderId: 'o', paid: true, refundNeeded: true }))).toBe('REFUND_PENDING');
    expect(orderStatusFor(env('order.cancelled', { orderId: 'o', paid: false, refundNeeded: false }))).toBe('CANCELLED');
    expect(orderStatusFor(env('matching.offer_exhausted', { orderId: 'o', attempts: 3 }))).toBe('NO_DRIVER');
  });
  it('trip events push trip.status to order, dispatch and org rooms', () => {
    const m = mapEvent(env('trip.delivered', { tripId: 't1', orderId: 'o1', driverId: 'd1', proofIds: [] }), { orgId: 'g1' });
    const ts = m.find((x) => x.event === 'trip.status')!;
    expect(ts.rooms).toEqual(['order:o1', 'dispatch']);
    expect(ts.payload.status).toBe('DELIVERED');
    expect(m.find((x) => x.event === 'fleet.trip.status')!.rooms).toEqual(['org:g1']);
    expect(tripStatusFor('trip.started')).toBe('DRIVER_EN_ROUTE');
  });
  it('payment events go to the customer room only when known', () => {
    expect(mapEvent(env('payment.failed', { paymentId: 'p', orderId: 'o' }))).toEqual([]);
    const m = mapEvent(env('payment.succeeded', { paymentId: 'p', orderId: 'o', amountSantim: 1, txRef: 't' }), { customerId: 'c1' });
    expect(m[0]).toMatchObject({ rooms: ['user:c1'], event: 'payment.status', payload: expect.objectContaining({ status: 'SUCCEEDED' }) });
  });
  it('driver presence goes to dispatch and the org room', () => {
    const m = mapEvent(env('supply.driver_online', { driverId: 'd1', at: 'now', position: { lat: 9, lng: 38 } }), { orgId: 'g1' });
    expect(m.map((x) => [x.event, x.rooms])).toEqual([['dispatch.driver', ['dispatch']], ['fleet.driver.status', ['org:g1']]]);
    expect(m[0].payload).toMatchObject({ driverId: 'd1', lat: 9, lng: 38, online: true });
  });
  it('bridges only relevant events', () => {
    expect(isBridged('order.created')).toBe(true);
    expect(isBridged('matching.offer_accepted')).toBe(false);
    expect(isBridged('identity.user.registered')).toBe(false);
  });
});
