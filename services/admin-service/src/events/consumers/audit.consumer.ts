import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { ALL_TOPICS } from '@yc/events';
import { EventConsumer, KafkaBus } from '@yc/kafka-kit';
import { config } from '../../config';
import { KAFKA_BUS, MessagingLifecycle, logger } from '../../infra/messaging.module';
import { AuditService } from '../../modules/audit/audit.service';

/**
 * Consumes all yc.*.events topics and stores a compact copy of each event in
 * audit_logs (design 5.12: "One place shows what happened").
 */
@Injectable()
export class AuditEventsConsumer implements OnModuleInit {
  constructor(
    @Inject(KAFKA_BUS) private readonly bus: KafkaBus,
    private readonly lifecycle: MessagingLifecycle,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    const consumer = new EventConsumer({
      bus: this.bus,
      groupId: config.SERVICE_NAME,
      topics: ALL_TOPICS,
      handlers: {},
      processed: this.lifecycle.processedStore(),
      logger,
      onAny: async (envelope) => {
        await this.audit.recordEvent(envelope, null);
      },
    });
    this.lifecycle.registerConsumer(consumer);
  }
}
