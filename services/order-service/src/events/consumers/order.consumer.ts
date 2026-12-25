import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { Topics } from '@yc/events';
import { EventConsumer, KafkaBus } from '@yc/kafka-kit';
import { config } from '../../config';
import { KAFKA_BUS, logger, MessagingLifecycle } from '../../infra/messaging.module';
import { OrderSagaService } from '../../modules/order/order-saga.service';

/**
 * Consumes (design 5.7): payment.succeeded, payment.failed, payment.refunded,
 * matching.offer_accepted, matching.offer_exhausted, trip.picked_up, trip.delivered,
 * trip.failed, admin.dispute_resolved — plus trip.cancelled (driver cancel -> re-match,
 * design 6.5 step 5) and admin.dispute_opened (-> DISPUTED, design 7.2 diagram).
 */
@Injectable()
export class OrderEventsConsumer implements OnModuleInit {
  constructor(
    @Inject(KAFKA_BUS) private readonly bus: KafkaBus,
    private readonly lifecycle: MessagingLifecycle,
    private readonly saga: OrderSagaService,
  ) {}

  build(): EventConsumer {
    return new EventConsumer({
      bus: this.bus,
      groupId: config.SERVICE_NAME,
      topics: [Topics.PAYMENT, Topics.MATCHING, Topics.TRIP, Topics.ADMIN],
      processed: this.lifecycle.processedStore(),
      logger,
      handlers: {
        'payment.succeeded': (e) => this.saga.onPaymentSucceeded(e),
        'payment.failed': (e) => this.saga.onPaymentFailed(e),
        'payment.refunded': (e) => this.saga.onPaymentRefunded(e),
        'matching.offer_accepted': (e) => this.saga.onOfferAccepted(e),
        'matching.offer_exhausted': (e) => this.saga.onOfferExhausted(e),
        'trip.picked_up': (e) => this.saga.onTripPickedUp(e),
        'trip.delivered': (e) => this.saga.onTripDelivered(e),
        'trip.cancelled': (e) => this.saga.onTripCancelled(e),
        'trip.failed': (e) => this.saga.onTripFailed(e),
        'admin.dispute_opened': (e) => this.saga.onDisputeOpened(e),
        'admin.dispute_resolved': (e) => this.saga.onDisputeResolved(e),
      },
    });
  }

  onModuleInit(): void {
    this.lifecycle.registerConsumer(this.build());
  }
}
