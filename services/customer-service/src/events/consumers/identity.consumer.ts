import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { Topics } from '@yc/events';
import { EventConsumer, KafkaBus } from '@yc/kafka-kit';
import { config } from '../../config';
import { KAFKA_BUS, MessagingLifecycle, logger } from '../../infra/messaging.module';
import { CustomersService } from '../../modules/customers/customers.service';

/** identity.user.registered → create the empty customer profile (design 5.4). Idempotent. */
@Injectable()
export class IdentityConsumer implements OnModuleInit {
  constructor(
    @Inject(KAFKA_BUS) private readonly bus: KafkaBus,
    private readonly lifecycle: MessagingLifecycle,
    private readonly customers: CustomersService,
  ) {}

  onModuleInit(): void {
    this.lifecycle.registerConsumer(
      new EventConsumer({
        bus: this.bus,
        groupId: config.SERVICE_NAME,
        topics: [Topics.IDENTITY],
        processed: this.lifecycle.processedStore(),
        logger,
        handlers: {
          'identity.user.registered': async (e) => {
            if (e.payload.role !== 'CUSTOMER') return;
            const p = e.payload as typeof e.payload & { companyName?: string | null; tinNumber?: string | null };
            await this.customers.createProfile({
              userId: p.userId,
              fullName: p.fullName ?? 'Customer',
              email: p.email ?? null,
              locale: p.locale ?? null,
              companyName: p.companyName ?? null,
              tinNumber: p.tinNumber ?? null,
            });
          },
        },
      }),
    );
  }
}
