import { Consumer, Kafka, logLevel, Producer } from 'kafkajs';
import type { Logger } from '@yc/observability';
import { ALL_DLQ_TOPICS, ALL_TOPICS } from '@yc/events';

export interface KafkaBusOptions {
  clientId: string;
  brokers: string[];
  enabled: boolean;
  logger: Logger;
}

export interface RawMessageHandler {
  (msg: { topic: string; partition: number; key: string | null; value: string | null; headers: Record<string, string> }): Promise<void>;
}

/**
 * Thin wrapper over kafkajs. When `enabled` is false (unit tests, local runs
 * without a broker) every call is a no-op so the service still serves HTTP
 * (design principle P7 "fail soft").
 */
export class KafkaBus {
  private kafka?: Kafka;
  private producer?: Producer;
  private consumers: Consumer[] = [];
  private connected = false;

  constructor(private readonly opts: KafkaBusOptions) {
    if (opts.enabled) {
      this.kafka = new Kafka({
        clientId: opts.clientId,
        brokers: opts.brokers,
        logLevel: logLevel.WARN,
        retry: { retries: 8, initialRetryTime: 300 },
      });
    }
  }

  get enabled(): boolean {
    return this.opts.enabled;
  }

  isConnected(): boolean {
    return !this.opts.enabled || this.connected;
  }

  async connect(): Promise<void> {
    if (!this.kafka) return;
    this.producer = this.kafka.producer({ allowAutoTopicCreation: true, idempotent: false });
    await this.producer.connect();
    this.connected = true;
    await this.ensureTopics().catch((err) => this.opts.logger.warn({ err: err?.message }, 'Could not ensure Kafka topics'));
  }

  /** Creates all design topics and DLQ topics if missing (dev convenience). */
  async ensureTopics(): Promise<void> {
    if (!this.kafka) return;
    const admin = this.kafka.admin();
    await admin.connect();
    try {
      const existing = new Set(await admin.listTopics());
      const missing = [...ALL_TOPICS, ...ALL_DLQ_TOPICS].filter((t) => !existing.has(t));
      if (missing.length) {
        await admin.createTopics({
          waitForLeaders: true,
          topics: missing.map((topic) => ({ topic, numPartitions: 3, replicationFactor: 1 })),
        });
      }
    } finally {
      await admin.disconnect();
    }
  }

  async publish(topic: string, key: string, value: unknown, headers: Record<string, string> = {}): Promise<void> {
    if (!this.opts.enabled) return;
    if (!this.producer || !this.connected) throw new Error('Kafka producer is not connected');
    await this.producer.send({
      topic,
      messages: [{ key, value: JSON.stringify(value), headers }],
    });
  }

  async subscribe(groupId: string, topics: string[], handler: RawMessageHandler): Promise<void> {
    if (!this.kafka) return;
    const consumer = this.kafka.consumer({ groupId, allowAutoTopicCreation: true });
    await consumer.connect();
    for (const topic of topics) {
      await consumer.subscribe({ topic, fromBeginning: false });
    }
    await consumer.run({
      eachMessage: async ({ topic, partition, message }) => {
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(message.headers ?? {})) {
          if (v !== undefined) headers[k] = Buffer.isBuffer(v) ? v.toString() : String(v);
        }
        await handler({
          topic,
          partition,
          key: message.key ? message.key.toString() : null,
          value: message.value ? message.value.toString() : null,
          headers,
        });
      },
    });
    this.consumers.push(consumer);
  }

  async disconnect(): Promise<void> {
    await Promise.allSettled(this.consumers.map((c) => c.disconnect()));
    if (this.producer) await this.producer.disconnect().catch(() => undefined);
    this.connected = false;
  }
}

/** Connects in the background with retry so a missing broker never blocks startup. */
export function connectInBackground(bus: KafkaBus, logger: Logger, onConnected?: () => Promise<void>): void {
  if (!bus.enabled) return;
  let delay = 1000;
  const attempt = async () => {
    try {
      await bus.connect();
      logger.info('Kafka connected');
      if (onConnected) await onConnected();
    } catch (err: any) {
      logger.warn({ err: err?.message }, `Kafka not reachable, retrying in ${delay} ms`);
      setTimeout(attempt, delay);
      delay = Math.min(delay * 2, 30_000);
    }
  };
  void attempt();
}
