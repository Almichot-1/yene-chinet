import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { Topics } from '@yc/events';
import { EventConsumer, KafkaBus } from '@yc/kafka-kit';
import { config } from '../../config';
import { KAFKA_BUS, MessagingLifecycle, logger } from '../../infra/messaging.module';
import { TripService } from '../../modules/trip/trip.service';

/** Consumes order.assigned (create trip) and order.cancelled (close trip) — design 5.9. */
@Injectable()
export class OrderEventsConsumer implements OnModuleInit {
  constructor(
    @Inject(KAFKA_BUS) private readonly bus: KafkaBus,
    private readonly lifecycle: MessagingLifecycle,
    private readonly trips: TripService,
  ) {}

  onModuleInit(): void {
    this.lifecycle.registerConsumer(
      new EventConsumer({
        bus: this.bus,
        groupId: config.SERVICE_NAME,
        topics: [Topics.ORDER],
        processed: this.lifecycle.processedStore(),
        logger,
        handlers: {
          'order.assigned': async (e) => {
            await this.trips.createFromAssignment(e.payload);
          },
          'order.cancelled': async (e) => {
            await this.trips.handleOrderCancelled(e.payload);
          },
        },
      }),
    );
  }
}
