import { createEnvelope } from '@yc/events';
import { Outbox } from '@yc/kafka-kit';
import { OrderSagaService } from '../../src/modules/order/order-saga.service';
import { OrderTransitions } from '../../src/modules/order/order-transitions';
import { baseOrder, fakeDb } from './fake-db';

const env = (type: any, payload: any) => createEnvelope(type, payload, { producer: 'test', aggregateId: payload.orderId ?? 'x', aggregateType: 't' });

function setup(order: any) {
  const db = fakeDb([order]);
  const outbox = new Outbox('order-service');
  const timers = { schedule: jest.fn(async () => undefined), setHandler: jest.fn() } as any;
  const contracts = { generateInBackground: jest.fn() } as any;
  const clients = { notification: { post: jest.fn(async () => ({})) } } as any;
  const saga = new OrderSagaService(db, new OrderTransitions(outbox), timers, clients, contracts, outbox);
  return { db, saga, timers, contracts };
}

describe('order saga (design 6.5)', () => {
  it('payment.succeeded moves AWAITING_PAYMENT -> SEARCHING and requests matching once', async () => {
    const { db, saga } = setup(baseOrder());
    const e = env('payment.succeeded', { paymentId: 'p1', orderId: 'o1', amountSantim: 174000, txRef: 'yc-o1-a' });
    await saga.onPaymentSucceeded(e);
    await saga.onPaymentSucceeded(e); // duplicate delivery
    expect(db.orders.get('o1')).toMatchObject({ status: 'SEARCHING', paid: true, paymentId: 'p1' });
    const requested = db.outbox.filter((x: any) => x.eventType === 'order.matching_requested');
    expect(requested).toHaveLength(1);
    expect(requested[0].payload.payload).toMatchObject({ orderId: 'o1', pickup: { lat: 9.01, lng: 38.75 }, vehicleCategory: 'ISUZU', totalSantim: 174000 });
    expect(db.history).toEqual([expect.objectContaining({ fromStatus: 'AWAITING_PAYMENT', toStatus: 'SEARCHING', actorRole: 'SYSTEM' })]);
  });

  it('payment.succeeded on a cancelled order asks for a refund (pending-payment gap)', async () => {
    const { db, saga } = setup(baseOrder({ status: 'CANCELLED', cancelReason: 'changed mind' }));
    await saga.onPaymentSucceeded(env('payment.succeeded', { paymentId: 'p1', orderId: 'o1', amountSantim: 174000, txRef: 't' }));
    expect(db.orders.get('o1').status).toBe('CANCELLED');
    const cancelled = db.outbox.find((x: any) => x.eventType === 'order.cancelled');
    expect(cancelled.payload.payload).toMatchObject({ paid: true, refundNeeded: true });
  });

  it('offer accepted -> ASSIGNED with a generated tripId; order.assigned carries it', async () => {
    const { db, saga } = setup(baseOrder({ status: 'SEARCHING', paid: true }));
    await saga.onOfferAccepted(env('matching.offer_accepted', { offerId: 'f1', orderId: 'o1', driverId: 'd1', vehicleId: 'v1' }));
    const o = db.orders.get('o1');
    expect(o).toMatchObject({ status: 'ASSIGNED', driverId: 'd1', vehicleId: 'v1' });
    expect(o.tripId).toMatch(/^[0-9a-f-]{36}$/);
    const assigned = db.outbox.find((x: any) => x.eventType === 'order.assigned');
    expect(assigned.payload.payload).toMatchObject({ orderId: 'o1', driverId: 'd1', tripId: o.tripId });
  });

  it('offer exhausted -> NO_DRIVER', async () => {
    const { db, saga } = setup(baseOrder({ status: 'SEARCHING' }));
    await saga.onOfferExhausted(env('matching.offer_exhausted', { orderId: 'o1', attempts: 3 }));
    expect(db.orders.get('o1').status).toBe('NO_DRIVER');
  });

  it('trip.picked_up -> PICKED_UP then IN_TRANSIT with two history rows', async () => {
    const { db, saga } = setup(baseOrder({ status: 'ASSIGNED', tripId: 't1', driverId: 'd1' }));
    await saga.onTripPickedUp(env('trip.picked_up', { tripId: 't1', orderId: 'o1', photoIds: [] }));
    expect(db.orders.get('o1').status).toBe('IN_TRANSIT');
    expect(db.history.map((h: any) => h.toStatus)).toEqual(['PICKED_UP', 'IN_TRANSIT']);
    expect(db.outbox.map((x: any) => x.eventType)).toEqual(['order.picked_up']);
  });

  it('trip.delivered -> DELIVERED and schedules completion after the dispute window', async () => {
    const { db, saga, timers, contracts } = setup(baseOrder({ status: 'IN_TRANSIT', tripId: 't1', driverId: 'd1' }));
    await saga.onTripDelivered(env('trip.delivered', { tripId: 't1', orderId: 'o1', driverId: 'd1', proofIds: [] }));
    expect(db.orders.get('o1').status).toBe('DELIVERED');
    expect(timers.schedule).toHaveBeenCalledWith('complete-after-delivery', 'o1', expect.any(Date));
    expect(contracts.generateInBackground).toHaveBeenCalledWith('o1');
  });

  it('driver cancels before pickup -> SEARCHING again with a new matching request', async () => {
    const { db, saga } = setup(baseOrder({ status: 'ASSIGNED', tripId: 't1', driverId: 'd1', paid: true }));
    await saga.onTripCancelled(env('trip.cancelled', { tripId: 't1', orderId: 'o1', cancelledBy: 'DRIVER', reason: 'breakdown' }));
    expect(db.orders.get('o1')).toMatchObject({ status: 'SEARCHING', driverId: null, tripId: null });
    expect(db.outbox.map((x: any) => x.eventType)).toEqual(['order.matching_requested']);
  });

  it('ignores a cancel for an old trip of the same order', async () => {
    const { db, saga } = setup(baseOrder({ status: 'ASSIGNED', tripId: 't2', driverId: 'd2' }));
    await saga.onTripCancelled(env('trip.cancelled', { tripId: 't1', orderId: 'o1', cancelledBy: 'DRIVER' }));
    expect(db.orders.get('o1').status).toBe('ASSIGNED');
  });

  it('trip.failed in transit -> DISPUTED', async () => {
    const { db, saga } = setup(baseOrder({ status: 'IN_TRANSIT', tripId: 't1' }));
    await saga.onTripFailed(env('trip.failed', { tripId: 't1', orderId: 'o1', reason: 'accident' }));
    expect(db.orders.get('o1').status).toBe('DISPUTED');
  });

  it('dispute opened before pickup -> DISPUTED; resolved for customer -> REFUND_PENDING -> REFUNDED', async () => {
    const { db, saga } = setup(baseOrder({ status: 'ASSIGNED', paid: true, paymentId: 'p1' }));
    await saga.onDisputeOpened(env('admin.dispute_opened', { disputeId: '11111111-1111-1111-1111-111111111111', orderId: 'o1', openedBy: 'c1' }));
    expect(db.orders.get('o1').status).toBe('DISPUTED');
    await saga.onDisputeResolved(env('admin.dispute_resolved', { disputeId: 'd', orderId: 'o1', decision: 'REFUND_CUSTOMER', refundSantim: 174000 }));
    expect(db.orders.get('o1').status).toBe('REFUND_PENDING');
    expect(db.outbox.find((x: any) => x.eventType === 'order.refund_requested').payload.payload.amountSantim).toBe(174000);
    await saga.onPaymentRefunded(env('payment.refunded', { paymentId: 'p1', refundId: 'r1', amountSantim: 174000, orderId: 'o1' }));
    expect(db.orders.get('o1').status).toBe('REFUNDED');
  });

  it('dispute resolved for the driver -> COMPLETED with order.completed', async () => {
    const { db, saga } = setup(baseOrder({ status: 'DISPUTED', driverId: 'd1' }));
    await saga.onDisputeResolved(env('admin.dispute_resolved', { disputeId: 'd', orderId: 'o1', decision: 'PAY_DRIVER', refundSantim: 0 }));
    expect(db.orders.get('o1').status).toBe('COMPLETED');
    expect(db.outbox.map((x: any) => x.eventType)).toEqual(['order.completed']);
  });

  it('ignores a dispute on an order that cannot be disputed', async () => {
    const { db, saga } = setup(baseOrder({ status: 'QUOTED' }));
    await saga.onDisputeOpened(env('admin.dispute_opened', { disputeId: 'x', orderId: 'o1', openedBy: 'c1' }));
    expect(db.orders.get('o1').status).toBe('QUOTED');
  });
});

describe('order timers (design 6.5 compensations)', () => {
  it('cancels an order unpaid for 30 minutes', async () => {
    const { db, saga } = setup(baseOrder({ checkoutAt: new Date(Date.now() - 31 * 60_000) }));
    await saga.onTimer('unpaid-expiry', 'o1');
    expect(db.orders.get('o1').status).toBe('CANCELLED');
    expect(db.outbox[0].payload.payload).toMatchObject({ paid: false, refundNeeded: false });
  });
  it('does not cancel before 30 minutes', async () => {
    const { db, saga } = setup(baseOrder({ checkoutAt: new Date(Date.now() - 5 * 60_000) }));
    await saga.onTimer('unpaid-expiry', 'o1');
    expect(db.orders.get('o1').status).toBe('AWAITING_PAYMENT');
  });
  it('expires a quote after 24 h', async () => {
    const { db, saga } = setup(baseOrder({ status: 'QUOTED', expiresAt: new Date(Date.now() - 1000) }));
    await saga.onTimer('quote-expiry', 'o1');
    expect(db.orders.get('o1').status).toBe('CANCELLED');
  });
  it('completes a delivered order after the 48 h window, skipping disputed ones', async () => {
    const old = new Date(Date.now() - 49 * 3_600_000);
    const a = setup(baseOrder({ status: 'DELIVERED', deliveredAt: old, driverId: 'd1' }));
    await a.saga.onTimer('complete-after-delivery', 'o1');
    expect(a.db.orders.get('o1').status).toBe('COMPLETED');
    const b = setup(baseOrder({ status: 'DISPUTED', deliveredAt: old }));
    await b.saga.onTimer('complete-after-delivery', 'o1');
    expect(b.db.orders.get('o1').status).toBe('DISPUTED');
  });
});

describe('order saga — remaining paths', () => {
  it('payment.failed keeps AWAITING_PAYMENT and records the reason', async () => {
    const { db, saga } = setup(baseOrder());
    await saga.onPaymentFailed(env('payment.failed', { paymentId: 'p1', orderId: 'o1', reason: 'declined' }));
    expect(db.orders.get('o1').status).toBe('AWAITING_PAYMENT');
    expect(db.history[0].reason).toContain('declined');
  });

  it('webhook before checkout commits: QUOTED -> AWAITING_PAYMENT -> SEARCHING', async () => {
    const { db, saga } = setup(baseOrder({ status: 'QUOTED' }));
    await saga.onPaymentSucceeded(env('payment.succeeded', { paymentId: 'p1', orderId: 'o1', amountSantim: 174000, txRef: 't' }));
    expect(db.history.map((h: any) => h.toStatus)).toEqual(['AWAITING_PAYMENT', 'SEARCHING']);
  });

  it('trip.failed before pickup re-matches', async () => {
    const { db, saga } = setup(baseOrder({ status: 'ASSIGNED', tripId: 't1', driverId: 'd1' }));
    await saga.onTripFailed(env('trip.failed', { tripId: 't1', orderId: 'o1', reason: 'no show' }));
    expect(db.orders.get('o1').status).toBe('SEARCHING');
  });

  it('trip events without an orderId resolve the order by tripId', async () => {
    const { db, saga } = setup(baseOrder({ status: 'PICKED_UP', tripId: 't1' }));
    await saga.onTripFailed(env('trip.failed', { tripId: 't1', reason: 'x' }));
    expect(db.orders.get('o1').status).toBe('DISPUTED');
  });

  it('sends the T-24h reminder once for scheduled shipments', async () => {
    const { db, saga } = setup(baseOrder({ status: 'ASSIGNED', scheduleType: 'scheduled', pickupSchedule: new Date(Date.now() + 3_600_000), driverId: 'd1', reminderSentAt: null }));
    const clients = (saga as any).clients;
    await saga.onTimer('scheduled-reminder', 'o1');
    await saga.onTimer('scheduled-reminder', 'o1');
    expect(clients.notification.post).toHaveBeenCalledTimes(2); // customer + driver, only on the first run
    expect(db.orders.get('o1').reminderSentAt).toBeInstanceOf(Date);
  });

  it('ignores an offer_accepted for an order that is no longer searching', async () => {
    const { db, saga } = setup(baseOrder({ status: 'REFUND_PENDING' }));
    await saga.onOfferAccepted(env('matching.offer_accepted', { offerId: 'f', orderId: 'o1', driverId: 'd1' }));
    expect(db.orders.get('o1').status).toBe('REFUND_PENDING');
    expect(db.outbox).toHaveLength(0);
  });
});
