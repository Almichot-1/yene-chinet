import { EventTypes, EVENT_TOPIC, ALL_TOPICS, createEnvelope, isEventEnvelope, dlqTopicFor } from '../src';

describe('event catalog', () => {
  it('maps every event type to a known topic', () => {
    for (const t of Object.values(EventTypes)) {
      expect(ALL_TOPICS).toContain(EVENT_TOPIC[t]);
    }
  });
  it('builds the design envelope', () => {
    const e = createEnvelope('payment.succeeded', { paymentId: 'p', orderId: 'o', amountSantim: 100, txRef: 'yc-o-1' }, { producer: 'payment-service', aggregateId: 'p', aggregateType: 'payment' });
    expect(isEventEnvelope(e)).toBe(true);
    expect(e.schemaVersion).toBe(1);
    expect(Object.keys(e).sort()).toEqual(['aggregateId','aggregateType','causationId','correlationId','eventId','eventType','occurredAt','payload','producer','schemaVersion']);
  });
  it('names DLQ topics', () => expect(dlqTopicFor('yc.order.events')).toBe('yc.order.dlq'));
});
