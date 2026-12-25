import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { AnyEventEnvelope, Topics } from '@yc/events';
import { EventConsumer, KafkaBus, ProcessedStore, connectInBackground } from '@yc/kafka-kit';
import { HealthRegistry } from '@yc/observability';
import { config, logger } from '../config';
import { isBridged, mapEvent, orderIdOf } from '../realtime/event-mapping';
import { Lru } from '../realtime/lru';
import { OrderDirectory } from '../realtime/order-directory';
import { SocketServer } from '../realtime/socket.server';

/** Bounded in-memory processed store: the gateway has no database (design 5.2). */
export function lruProcessedStore(max = 100_000): ProcessedStore {
  const seen = new Lru<string, true>(max);
  return {
    async has(id, c) {
      return seen.has(`${c}:${id}`);
    },
    async mark(id, c) {
      seen.set(`${c}:${id}`, true);
    },
  };
}

/** Kafka → Socket.IO bridge. */
@Injectable()
export class KafkaBridge implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly bus = new KafkaBus({
    clientId: config.SERVICE_NAME,
    brokers: config.KAFKA_BROKERS.split(',').map((b) => b.trim()),
    enabled: config.KAFKA_ENABLED,
    logger,
  });

  constructor(
    private readonly sockets: SocketServer,
    private readonly orders: OrderDirectory,
    private readonly health: HealthRegistry,
  ) {}

  onApplicationBootstrap(): void {
    this.health.register('kafka', async () => {
      if (!this.bus.isConnected()) throw new Error('not connected');
    });
    const consumer = new EventConsumer({
      bus: this.bus,
      groupId: config.SERVICE_NAME,
      topics: [Topics.ORDER, Topics.MATCHING, Topics.TRIP, Topics.PAYMENT, Topics.SUPPLY],
      handlers: {},
      processed: lruProcessedStore(),
      logger,
      retryDelaysMs: [200, 1000],
      onAny: async (e) => {
        await this.handle(e);
      },
    });
    connectInBackground(this.bus, logger, () => consumer.start());
  }

  async onModuleDestroy(): Promise<void> {
    await this.bus.disconnect();
  }

  /** Exposed for tests. */
  async handle(e: AnyEventEnvelope): Promise<number> {
    if (!isBridged(e.eventType)) return 0;
    this.orders.learn(e);
    const orderId = orderIdOf(e);
    const needPoints = e.eventType === 'matching.offer_created' || e.eventType === 'order.assigned';
    let info = orderId ? this.orders.cached(orderId) ?? {} : {};
    if (orderId && (needPoints || !info.customerId)) info = (await this.orders.lookup(orderId, needPoints)) ?? info;
    if (e.eventType.startsWith('supply.driver_')) {
      const orgId = this.orders.orgOfDriver((e.payload as any).driverId);
      info = { ...info, orgId: orgId ?? null };
    }
    let sent = 0;
    for (const m of mapEvent(e, info)) {
      if (this.sockets.emit(m.rooms, m.event, m.payload, { messageId: m.messageId, dedupeKey: m.dedupeKey })) sent += 1;
    }
    return sent;
  }
}
