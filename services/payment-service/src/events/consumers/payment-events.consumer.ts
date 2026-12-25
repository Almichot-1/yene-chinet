import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { EventConsumer, EventHandlers, KafkaBus } from '@yc/kafka-kit';
import { Topics } from '@yc/events';
import { config } from '../../config';
import { KAFKA_BUS, MessagingLifecycle, logger } from '../../infra/messaging.module';
import { SettlementService } from '../../modules/wallet/settlement.service';

/**
 * Consumes (design 5.10 + CONVENTIONS §6): trip.delivered, order.cancelled,
 * admin.dispute_opened, admin.dispute_resolved, supply.agent_commission_created,
 * supply.kyc_approved. Idempotent via processed_events and posting references.
 */
@Injectable()
export class PaymentEventsConsumer implements OnModuleInit {
  constructor(
    @Inject(KAFKA_BUS) private readonly bus: KafkaBus,
    private readonly lifecycle: MessagingLifecycle,
    private readonly settlement: SettlementService,
  ) {}

  handlers(): EventHandlers {
    return {
      'trip.delivered': async (e) => {
        await this.settlement.postDelivery(e.payload.orderId, e.payload.driverId, e.payload.tripId);
      },
      'order.cancelled': async (e) => {
        await this.settlement.onOrderCancelled(e.payload);
      },
      'admin.dispute_opened': async (e) => {
        await this.settlement.onDisputeOpened(e.payload.orderId);
      },
      'admin.dispute_resolved': async (e) => {
        await this.settlement.onDisputeResolved(e.payload);
      },
      'supply.agent_commission_created': async (e) => {
        await this.settlement.creditCommission(e.payload);
      },
      'supply.kyc_approved': async (e) => {
        // Commission money moves on supply.agent_commission_created (Supply creates the row on approval).
        if (e.payload.agentId) logger.info({ caseId: e.payload.caseId, agentId: e.payload.agentId }, 'KYC approved by agent case; awaiting commission event');
      },
    };
  }

  onModuleInit(): void {
    this.lifecycle.registerConsumer(
      new EventConsumer({
        bus: this.bus,
        groupId: config.SERVICE_NAME,
        topics: [Topics.TRIP, Topics.ORDER, Topics.ADMIN, Topics.SUPPLY],
        handlers: this.handlers(),
        processed: this.lifecycle.processedStore(),
        logger,
      }),
    );
  }
}
