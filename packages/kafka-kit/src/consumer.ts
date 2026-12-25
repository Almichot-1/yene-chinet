import type { Logger } from '@yc/observability';
import { runWithContext } from '@yc/observability';
import { AnyEventEnvelope, EventEnvelope, EventType, dlqTopicFor, isEventEnvelope } from '@yc/events';
import { KafkaBus } from './bus';

/**
 * Idempotent consumer (design Section 6.4).
 * Every consuming service has this Prisma model (table `processed_events`):
 *
 * model ProcessedEvent {
 *   eventId     String   @map("event_id") @db.Uuid
 *   consumer    String
 *   eventType   String   @map("event_type")
 *   processedAt DateTime @default(now()) @map("processed_at")
 *   @@id([eventId, consumer])
 *   @@map("processed_events")
 * }
 */
export interface ProcessedStore {
  has(eventId: string, consumer: string): Promise<boolean>;
  mark(eventId: string, consumer: string, eventType: string): Promise<void>;
}

export function prismaProcessedStore(delegate: any): ProcessedStore {
  return {
    async has(eventId, consumer) {
      const row = await delegate.findUnique({ where: { eventId_consumer: { eventId, consumer } } });
      return !!row;
    },
    async mark(eventId, consumer, eventType) {
      try {
        await delegate.create({ data: { eventId, consumer, eventType } });
      } catch (err: any) {
        if (err?.code !== 'P2002') throw err;
      }
    },
  };
}

/** In-memory store for unit tests. */
export function memoryProcessedStore(): ProcessedStore & { size(): number } {
  const seen = new Set<string>();
  return {
    async has(id, c) {
      return seen.has(`${id}:${c}`);
    },
    async mark(id, c) {
      seen.add(`${id}:${c}`);
    },
    size: () => seen.size,
  };
}

export type EventHandler<T extends EventType = EventType> = (envelope: EventEnvelope<T>) => Promise<void>;

export type EventHandlers = { [K in EventType]?: EventHandler<K> };

export interface EventConsumerOptions {
  bus: KafkaBus;
  /** Consumer group, e.g. `order-service`. Also the `consumer` key in processed_events. */
  groupId: string;
  topics: string[];
  handlers: EventHandlers;
  processed: ProcessedStore;
  logger: Logger;
  /** Retry delays in ms. Default 1 s, 4 s, 16 s (design Section 6.4). */
  retryDelaysMs?: number[];
  /** Optional catch-all, called for every valid envelope (Admin audit, Notification). */
  onAny?: (envelope: AnyEventEnvelope) => Promise<void>;
}

export class EventConsumer {
  constructor(private readonly opts: EventConsumerOptions) {}

  async start(): Promise<void> {
    await this.opts.bus.subscribe(this.opts.groupId, this.opts.topics, async (msg) => {
      if (!msg.value) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(msg.value);
      } catch {
        await this.deadLetter(msg.topic, msg.value, 'Invalid JSON');
        return;
      }
      if (!isEventEnvelope(parsed)) {
        await this.deadLetter(msg.topic, msg.value, 'Not an event envelope');
        return;
      }
      await this.handle(parsed, msg.topic);
    });
  }

  /** Processes one envelope with idempotency, retries and DLQ. Exposed for tests. */
  async handle(envelope: AnyEventEnvelope, topic = 'unknown'): Promise<'processed' | 'duplicate' | 'ignored' | 'dead-lettered'> {
    const handler = this.opts.handlers[envelope.eventType] as EventHandler | undefined;
    if (!handler && !this.opts.onAny) return 'ignored';
    if (await this.opts.processed.has(envelope.eventId, this.opts.groupId)) return 'duplicate';

    const delays = this.opts.retryDelaysMs ?? [1000, 4000, 16000];
    let lastErr: unknown;
    for (let attempt = 0; attempt <= delays.length; attempt += 1) {
      try {
        await runWithContext(
          { requestId: envelope.eventId, correlationId: envelope.correlationId ?? envelope.eventId },
          async () => {
            if (this.opts.onAny) await this.opts.onAny(envelope);
            if (handler) await handler(envelope as any);
          },
        );
        await this.opts.processed.mark(envelope.eventId, this.opts.groupId, envelope.eventType);
        return 'processed';
      } catch (err) {
        lastErr = err;
        this.opts.logger.warn(
          { eventId: envelope.eventId, eventType: envelope.eventType, attempt, err: (err as Error)?.message },
          'Event handler failed',
        );
        if (attempt < delays.length) await new Promise((r) => setTimeout(r, delays[attempt]));
      }
    }
    await this.deadLetter(topic, JSON.stringify(envelope), (lastErr as Error)?.message ?? 'handler failed');
    await this.opts.processed.mark(envelope.eventId, this.opts.groupId, envelope.eventType);
    return 'dead-lettered';
  }

  private async deadLetter(topic: string, value: string, reason: string): Promise<void> {
    const dlq = dlqTopicFor(topic);
    this.opts.logger.error({ topic, dlq, reason }, 'Sending event to dead-letter topic');
    try {
      await this.opts.bus.publish(dlq, this.opts.groupId, { failedBy: this.opts.groupId, reason, original: value, at: new Date().toISOString() });
    } catch (err: any) {
      this.opts.logger.error({ err: err?.message }, 'Dead-letter publish failed');
    }
  }
}
