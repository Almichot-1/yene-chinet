import { createEnvelope } from '@yc/events';
import { EventConsumer, KafkaBus, memoryProcessedStore } from '@yc/kafka-kit';
import { createLogger } from '@yc/observability';
import { EventsConsumer } from '../../src/events/consumers/events.consumer';

const logger = createLogger({ service: 't', level: 'silent' });

function setup() {
  const sent: any[] = [];
  const notifications: any = { sendSafe: async (r: any) => { sent.push(r); } };
  const upstreams: any = { order: async () => ({ customerId: 'cust-1', driverId: 'drv-1' }), org: async () => ({ ownerUserId: 'owner-1' }) };
  const c = new EventsConsumer({} as any, {} as any, {} as any, upstreams, notifications);
  return { sent, handlers: c.handlers() };
}

describe('event -> template mapping', () => {
  it('payment.succeeded notifies the customer with the ETB amount (money -> SMS by template)', async () => {
    const { sent, handlers } = setup();
    await handlers['payment.succeeded']!(createEnvelope('payment.succeeded', { paymentId: 'p', orderId: 'o', amountSantim: 1850000, txRef: 't' }, { producer: 'payment-service', aggregateId: 'p', aggregateType: 'payment' }) as any);
    expect(sent[0]).toMatchObject({ templateKey: 'payment_received', userId: 'cust-1', data: { amountEtb: '18500.00' } });
  });

  it('order.assigned notifies customer and driver', async () => {
    const { sent, handlers } = setup();
    await handlers['order.assigned']!(createEnvelope('order.assigned', { orderId: 'o', driverId: 'drv-9', tripId: 't', customerId: 'cust-9' }, { producer: 'order-service', aggregateId: 'o', aggregateType: 'order' }) as any);
    expect(sent.map((s) => [s.templateKey, s.userId])).toEqual([['driver_assigned', 'cust-9'], ['job_assigned', 'drv-9']]);
  });

  it('offer_created goes to the driver with the jobRequest route', async () => {
    const { sent, handlers } = setup();
    await handlers['matching.offer_created']!(createEnvelope('matching.offer_created', { offerId: 'of', orderId: 'o', driverId: 'd', expiresAt: 'x' }, { producer: 'matching-service', aggregateId: 'of', aggregateType: 'offer' }) as any);
    expect(sent[0]).toMatchObject({ templateKey: 'offer_new', userId: 'd', data: { route: 'jobRequest' } });
  });

  it('a duplicate event sends only once (idempotent consumer)', async () => {
    const { sent, handlers } = setup();
    const consumer = new EventConsumer({ bus: new KafkaBus({ clientId: 't', brokers: [], enabled: false, logger }), groupId: 'notification-service', topics: [], processed: memoryProcessedStore(), logger, handlers });
    const env = createEnvelope('wallet.credited', { walletId: 'w', userId: 'u', amountSantim: 100, ref: 'r' }, { producer: 'payment-service', aggregateId: 'w', aggregateType: 'wallet' });
    await consumer.handle(env);
    await consumer.handle(env);
    expect(sent).toHaveLength(1);
  });
});
