import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { Topics } from '@yc/events';
import { EventConsumer, KafkaBus } from '@yc/kafka-kit';
import { KAFKA_BUS, logger, MessagingLifecycle } from '../../infra/messaging.module';
import type { MatchingEngine } from '../../modules/matching/engine';
import { MATCHING_ENGINE } from '../../modules/matching/tokens';
import { config } from '../../config';

/**
 * Consumes (design 5.8): order.matching_requested, order.cancelled, trip.delivered,
 * review.created (+ rating.updated, and trip.cancelled for the old driver-cancel penalty).
 */
@Injectable()
export class MatchingConsumer implements OnModuleInit {
  constructor(
    @Inject(KAFKA_BUS) private readonly bus: KafkaBus,
    private readonly lifecycle: MessagingLifecycle,
    @Inject(MATCHING_ENGINE) private readonly engine: MatchingEngine,
  ) {}

  onModuleInit(): void {
    this.lifecycle.registerConsumer(
      new EventConsumer({
        bus: this.bus,
        groupId: config.SERVICE_NAME,
        topics: [Topics.ORDER, Topics.TRIP],
        processed: this.lifecycle.processedStore(),
        logger,
        handlers: {
          'order.matching_requested': async (e) => {
            await this.engine.startFromRequest(e.payload);
          },
          'order.cancelled': async (e) => {
            await this.engine.cancelOrder(e.payload.orderId, 'ORDER_CANCELLED');
          },
          'trip.delivered': async (e) => {
            await this.engine.onTripDelivered(e.payload);
          },
          'trip.cancelled': async (e) => {
            await this.engine.onTripCancelled(e.payload);
          },
          'review.created': async (e) => {
            await this.engine.onReviewCreated(e.payload);
          },
          'rating.updated': async (e) => {
            await this.engine.onRatingUpdated(e.payload);
          },
        },
      }),
    );
  }
}
