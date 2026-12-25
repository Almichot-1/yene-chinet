import { randomUUID } from 'crypto';
import { EventPayloads, EventType, topicFor } from './catalog';

/** Standard event envelope (design Section 6.3). */
export interface EventEnvelope<T extends EventType = EventType> {
  eventId: string;
  eventType: T;
  occurredAt: string;
  producer: string;
  aggregateId: string;
  aggregateType: string;
  correlationId: string | null;
  causationId: string | null;
  schemaVersion: number;
  payload: EventPayloads[T];
}

export type AnyEventEnvelope = { [K in EventType]: EventEnvelope<K> }[EventType];

export interface CreateEnvelopeOptions {
  producer: string;
  aggregateId: string;
  aggregateType: string;
  correlationId?: string | null;
  causationId?: string | null;
  schemaVersion?: number;
  eventId?: string;
  occurredAt?: Date;
}

export function createEnvelope<T extends EventType>(
  eventType: T,
  payload: EventPayloads[T],
  opts: CreateEnvelopeOptions,
): EventEnvelope<T> {
  return {
    eventId: opts.eventId ?? randomUUID(),
    eventType,
    occurredAt: (opts.occurredAt ?? new Date()).toISOString(),
    producer: opts.producer,
    aggregateId: opts.aggregateId,
    aggregateType: opts.aggregateType,
    correlationId: opts.correlationId ?? null,
    causationId: opts.causationId ?? null,
    schemaVersion: opts.schemaVersion ?? 1,
    payload,
  };
}

/** Basic structural check for an incoming envelope (consumer side). */
export function isEventEnvelope(value: unknown): value is AnyEventEnvelope {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.eventId === 'string' &&
    typeof v.eventType === 'string' &&
    typeof v.occurredAt === 'string' &&
    typeof v.producer === 'string' &&
    typeof v.schemaVersion === 'number' &&
    typeof v.payload === 'object' &&
    v.payload !== null
  );
}

export function envelopeTopic(envelope: { eventType: EventType }): string {
  return topicFor(envelope.eventType);
}
