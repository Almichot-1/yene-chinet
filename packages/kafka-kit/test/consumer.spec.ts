import { EventConsumer, memoryProcessedStore, KafkaBus } from '../src';
import { createEnvelope } from '@yc/events';
import { createLogger } from '@yc/observability';

const logger = createLogger({ service: 'test', level: 'silent' });

describe('EventConsumer', () => {
  const bus = new KafkaBus({ clientId: 't', brokers: [], enabled: false, logger });
  const env = createEnvelope('trip.delivered', { tripId: 't1', orderId: 'o1', driverId: 'd1', proofIds: [] }, { producer: 'trip-service', aggregateId: 't1', aggregateType: 'trip' });

  it('processes an event once even when delivered twice', async () => {
    const processed = memoryProcessedStore();
    let calls = 0;
    const c = new EventConsumer({ bus, groupId: 'payment-service', topics: [], processed, logger, handlers: { 'trip.delivered': async () => { calls += 1; } } });
    expect(await c.handle(env)).toBe('processed');
    expect(await c.handle(env)).toBe('duplicate');
    expect(calls).toBe(1);
  });

  it('retries then dead-letters a failing handler', async () => {
    const processed = memoryProcessedStore();
    let calls = 0;
    const c = new EventConsumer({ bus, groupId: 'g', topics: [], processed, logger, retryDelaysMs: [1, 1, 1], handlers: { 'trip.delivered': async () => { calls += 1; throw new Error('boom'); } } });
    expect(await c.handle(env)).toBe('dead-lettered');
    expect(calls).toBe(4);
  });

  it('ignores events without a handler', async () => {
    const c = new EventConsumer({ bus, groupId: 'g', topics: [], processed: memoryProcessedStore(), logger, handlers: {} });
    expect(await c.handle(env)).toBe('ignored');
  });
});
