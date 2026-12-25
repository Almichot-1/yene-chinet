/**
 * Consumer-side contract tests between order-service and its producers (payment, matching, trip,
 * admin). Each event carries only the fields packages/events/asyncapi.yaml marks as required.
 * Producer-side contracts are enforced by Outbox.add (strict in tests) for every event this
 * service writes, so the saga below also checks the events order-service publishes.
 */
import { createEnvelope, minimalEventPayload, validateEventPayload } from '@yc/events';
import { Outbox } from '@yc/kafka-kit';
import { OrderSagaService } from '../../src/modules/order/order-saga.service';
import { OrderTransitions } from '../../src/modules/order/order-transitions';
import { baseOrder, fakeDb } from '../unit/fake-db';

const env = (type: any, payload: any) => createEnvelope(type, payload, { producer: 'contract-test', aggregateId: 'o1', aggregateType: 'order' });

function setup(order: any) {
  const db = fakeDb([order]);
  const outbox = new Outbox('order-service');
  const timers = { schedule: jest.fn(async () => undefined), setHandler: jest.fn() } as any;
  const saga = new OrderSagaService(db, new OrderTransitions(outbox), timers, { notification: { post: jest.fn(async () => ({})) } } as any, { generateInBackground: jest.fn() } as any, outbox);
  return { db, saga };
}

describe('order-service consumer contracts (minimal payloads)', () => {
  it('payment.succeeded (payment-service) -> SEARCHING, and order.matching_requested meets its contract', async () => {
    const { db, saga } = setup(baseOrder());
    await saga.onPaymentSucceeded(env('payment.succeeded', minimalEventPayload('payment.succeeded', { orderId: 'o1', amountSantim: 174000 })));
    expect(db.orders.get('o1').status).toBe('SEARCHING');
    const out = db.outbox.find((x: any) => x.eventType === 'order.matching_requested');
    expect(validateEventPayload('order.matching_requested', out.payload.payload)).toEqual([]);
  });

  it('matching.offer_accepted (matching-service) -> ASSIGNED, and order.assigned meets its contract', async () => {
    const { db, saga } = setup(baseOrder({ status: 'SEARCHING', paid: true }));
    await saga.onOfferAccepted(env('matching.offer_accepted', minimalEventPayload('matching.offer_accepted', { orderId: 'o1', driverId: 'd1' })));
    expect(db.orders.get('o1').status).toBe('ASSIGNED');
    const out = db.outbox.find((x: any) => x.eventType === 'order.assigned');
    expect(validateEventPayload('order.assigned', out.payload.payload)).toEqual([]);
  });

  it('matching.offer_exhausted (matching-service) -> NO_DRIVER', async () => {
    const { db, saga } = setup(baseOrder({ status: 'SEARCHING' }));
    await saga.onOfferExhausted(env('matching.offer_exhausted', minimalEventPayload('matching.offer_exhausted', { orderId: 'o1' })));
    expect(db.orders.get('o1').status).toBe('NO_DRIVER');
  });

  it('trip.picked_up and trip.delivered (trip-service) with required fields only', async () => {
    const { db, saga } = setup(baseOrder({ status: 'ASSIGNED', tripId: 't1', driverId: 'd1' }));
    await saga.onTripPickedUp(env('trip.picked_up', minimalEventPayload('trip.picked_up', { orderId: 'o1', tripId: 't1' })));
    expect(db.orders.get('o1').status).toBe('IN_TRANSIT');
    await saga.onTripDelivered(env('trip.delivered', minimalEventPayload('trip.delivered', { orderId: 'o1', tripId: 't1', driverId: 'd1' })));
    expect(db.orders.get('o1').status).toBe('DELIVERED');
  });
});
