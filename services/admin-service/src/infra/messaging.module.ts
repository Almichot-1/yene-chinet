import { Global, Inject, Injectable, Module, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { HealthRegistry, createLogger } from '@yc/observability';
import { EventConsumer, KafkaBus, Outbox, OutboxRelay, connectInBackground, prismaProcessedStore } from '@yc/kafka-kit';
import { config } from '../config';
import { PrismaService } from './prisma.service';

export const KAFKA_BUS = Symbol('KAFKA_BUS');
export const logger = createLogger({ service: config.SERVICE_NAME });

/**
 * Kafka bus + transactional outbox relay (+ consumers when the service has any).
 * Consumers are registered by providers via registerConsumer() and started after Kafka connects.
 */
@Injectable()
export class MessagingLifecycle implements OnApplicationBootstrap, OnModuleDestroy {
  private relay?: OutboxRelay;
  private consumers: EventConsumer[] = [];

  constructor(
    @Inject(KAFKA_BUS) private readonly bus: KafkaBus,
    private readonly prisma: PrismaService,
    private readonly health: HealthRegistry,
  ) {}

  onApplicationBootstrap(): void {
    this.health.register('database', async () => {
      await this.prisma.$queryRaw`SELECT 1`;
    });
    this.health.register('kafka', async () => {
      if (!this.bus.isConnected()) throw new Error('not connected');
    });
    this.relay = new OutboxRelay({ prisma: this.prisma, bus: this.bus, logger });
    connectInBackground(this.bus, logger, async () => {
      this.relay!.start();
      for (const c of this.consumers) await c.start();
    });
  }

  async onModuleDestroy(): Promise<void> {
    this.relay?.stop();
    await this.bus.disconnect();
  }

  /** Kept for symmetry with services that consume events. */
  registerConsumer(c: EventConsumer): void {
    this.consumers.push(c);
  }

  processedStore() {
    return prismaProcessedStore(this.prisma.processedEvent);
  }
}

@Global()
@Module({
  providers: [
    PrismaService,
    {
      provide: KAFKA_BUS,
      useFactory: () =>
        new KafkaBus({
          clientId: config.SERVICE_NAME,
          brokers: config.KAFKA_BROKERS.split(',').map((b) => b.trim()),
          enabled: config.KAFKA_ENABLED,
          logger,
        }),
    },
    { provide: Outbox, useValue: new Outbox(config.SERVICE_NAME) },
    MessagingLifecycle,
  ],
  exports: [PrismaService, KAFKA_BUS, Outbox, MessagingLifecycle],
})
export class MessagingModule {}
