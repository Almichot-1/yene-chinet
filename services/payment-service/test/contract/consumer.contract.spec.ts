/**
 * Consumer-side contract tests (assignment §5 "at least one contract test between components").
 * payment-service must process every event it consumes when the producer sends only the
 * fields the contract (packages/events/asyncapi.yaml) marks as required.
 */
import { createEnvelope, minimalEventPayload, validateEventPayload } from '@yc/events';
import { EventConsumer, KafkaBus, memoryProcessedStore } from '@yc/kafka-kit';
import { createLogger } from '@yc/observability';
import { PaymentEventsConsumer } from '../../src/events/consumers/payment-events.consumer';
import { DRIVER, ORDER, build, paidOrder } from '../helpers/fixtures';

const logger = createLogger({ service: 't', level: 'silent' });

function consumerFor(ctx: ReturnType<typeof build>) {
  const bus = new KafkaBus({ clientId: 't', brokers: [], enabled: false, logger });
  const handlers = new PaymentEventsConsumer(bus, { registerConsumer: jest.fn(), processedStore: memoryProcessedStore } as any, ctx.settlement).handlers();
  return new EventConsumer({ bus, groupId: 'payment-service', topics: [], processed: memoryProcessedStore(), logger, handlers, retryDelaysMs: [] });
}

const env = (type: any, payload: any) => createEnvelope(type, payload, { producer: 'contract-test', aggregateId: ORDER, aggregateType: 'order' });

describe('payment-service consumer contracts', () => {
  it('trip.delivered (trip-service -> payment-service): required fields only credits the driver', async () => {
    const ctx = build();
    await paidOrder(ctx);
    const payload = minimalEventPayload('trip.delivered', { orderId: ORDER, driverId: DRIVER, tripId: 'trip-c1' });
    expect(validateEventPayload('trip.delivered', payload)).toEqual([]);
    expect(await consumerFor(ctx).handle(env('trip.delivered', payload))).toBe('processed');
    expect((await ctx.wallet.getWallet(DRIVER)).balanceSantim).toBeGreaterThan(0);
  });

  it('admin.dispute_opened (admin-service -> payment-service): required fields only holds the credit', async () => {
    const ctx = build();
    await paidOrder(ctx);
    await ctx.settlement.postDelivery(ORDER, DRIVER);
    const payload = minimalEventPayload('admin.dispute_opened', { orderId: ORDER });
    expect(await consumerFor(ctx).handle(env('admin.dispute_opened', payload))).toBe('processed');
    expect((await ctx.wallet.getWallet(DRIVER)).heldSantim).toBeGreaterThan(0);
  });

  it('order.cancelled (order-service -> payment-service): required fields only is accepted', async () => {
    const ctx = build();
    await paidOrder(ctx);
    const payload = minimalEventPayload('order.cancelled', { orderId: ORDER, paid: true, refundNeeded: true });
    expect(await consumerFor(ctx).handle(env('order.cancelled', payload))).toBe('processed');
  });

  it('every event the consumer handles is part of the contract', () => {
    const ctx = build();
    const bus = new KafkaBus({ clientId: 't', brokers: [], enabled: false, logger });
    const handlers = new PaymentEventsConsumer(bus, { registerConsumer: jest.fn(), processedStore: memoryProcessedStore } as any, ctx.settlement).handlers();
    for (const type of Object.keys(handlers)) expect(validateEventPayload(type, minimalEventPayload(type as any))).toEqual([]);
  });
});
