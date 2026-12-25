import type { Logger } from '@yc/observability';
import { EventContractError, EventEnvelope, EventPayloads, EventType, createEnvelope, topicFor, validateEventPayload } from '@yc/events';
import { getCorrelationId } from '@yc/observability';
import { KafkaBus } from './bus';

/**
 * Transactional outbox (design Section 6.4).
 * Every service that publishes has this Prisma model (snake_case table `outbox_events`):
 *
 * model OutboxEvent {
 *   id          String    @id @db.Uuid          // = eventId
 *   topic       String
 *   eventType   String    @map("event_type")
 *   aggregateId String    @map("aggregate_id")
 *   payload     Json                            // full envelope
 *   status      String    @default("PENDING")   // PENDING | SENT | FAILED
 *   attempts    Int       @default(0)
 *   lastError   String?   @map("last_error")
 *   createdAt   DateTime  @default(now()) @map("created_at")
 *   sentAt      DateTime? @map("sent_at")
 *   @@index([status, createdAt])
 *   @@map("outbox_events")
 * }
 *
 * Write the outbox row in the SAME transaction as the state change:
 *   await prisma.$transaction(async (tx) => { ...; await outbox.add(tx, 'order.created', payload, {...}) })
 */

export interface OutboxAddOptions {
  aggregateId: string;
  aggregateType: string;
  causationId?: string | null;
  correlationId?: string | null;
}

export class Outbox {
  constructor(private readonly producer: string) {}

  /** Builds the envelope and inserts it through `tx.outboxEvent`. Returns the envelope. */
  async add<T extends EventType>(
    tx: { outboxEvent: { create: (args: any) => Promise<unknown> } },
    eventType: T,
    payload: EventPayloads[T],
    opts: OutboxAddOptions,
  ): Promise<EventEnvelope<T>> {
    // Producer-side contract check (asyncapi.yaml). Strict in tests, logged elsewhere so a
    // contract slip never blocks a business transaction in production.
    const problems = validateEventPayload(eventType, payload);
    if (problems.length) {
      if (process.env.NODE_ENV === 'test' || process.env.EVENT_CONTRACT_STRICT === 'true') {
        throw new EventContractError(eventType, problems);
      }
      // eslint-disable-next-line no-console
      console.warn(JSON.stringify({ level: 'warn', msg: 'Event contract violation', eventType, problems }));
    }
    const envelope = createEnvelope(eventType, payload, {
      producer: this.producer,
      aggregateId: opts.aggregateId,
      aggregateType: opts.aggregateType,
      causationId: opts.causationId ?? null,
      correlationId: opts.correlationId ?? getCorrelationId() ?? null,
    });
    await tx.outboxEvent.create({
      data: {
        id: envelope.eventId,
        topic: topicFor(eventType),
        eventType,
        aggregateId: opts.aggregateId,
        payload: envelope as any,
        status: 'PENDING',
      },
    });
    return envelope;
  }
}

export interface OutboxRelayOptions {
  prisma: { outboxEvent: any };
  bus: KafkaBus;
  logger: Logger;
  intervalMs?: number;
  batchSize?: number;
  maxAttempts?: number;
}

/** Background worker: publishes PENDING outbox rows and marks them SENT. */
export class OutboxRelay {
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly opts: OutboxRelayOptions) {}

  start(): void {
    if (!this.opts.bus.enabled || this.timer) return;
    this.timer = setInterval(() => void this.tick(), this.opts.intervalMs ?? 1000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** One relay pass. Exposed for tests. Returns the number of events sent. */
  async tick(): Promise<number> {
    if (this.running || !this.opts.bus.isConnected()) return 0;
    this.running = true;
    let sent = 0;
    try {
      const rows = await this.opts.prisma.outboxEvent.findMany({
        where: { status: 'PENDING' },
        orderBy: { createdAt: 'asc' },
        take: this.opts.batchSize ?? 100,
      });
      for (const row of rows) {
        try {
          await this.opts.bus.publish(row.topic, row.aggregateId, row.payload, {
            eventType: row.eventType,
            eventId: row.id,
          });
          await this.opts.prisma.outboxEvent.update({
            where: { id: row.id },
            data: { status: 'SENT', sentAt: new Date(), attempts: { increment: 1 } },
          });
          sent += 1;
        } catch (err: any) {
          const attempts = (row.attempts ?? 0) + 1;
          await this.opts.prisma.outboxEvent.update({
            where: { id: row.id },
            data: {
              attempts,
              lastError: String(err?.message ?? err).slice(0, 500),
              status: attempts >= (this.opts.maxAttempts ?? 50) ? 'FAILED' : 'PENDING',
            },
          });
          this.opts.logger.warn({ eventId: row.id, err: err?.message }, 'Outbox publish failed');
          break; // keep per-aggregate order: retry on next tick
        }
      }
    } catch (err: any) {
      this.opts.logger.error({ err: err?.message }, 'Outbox relay pass failed');
    } finally {
      this.running = false;
    }
    return sent;
  }
}
