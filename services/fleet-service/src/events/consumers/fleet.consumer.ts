import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { Topics } from '@yc/events';
import { EventConsumer, KafkaBus } from '@yc/kafka-kit';
import { config } from '../../config';
import { PrismaService } from '../../infra/prisma.service';
import { KAFKA_BUS, MessagingLifecycle, logger } from '../../infra/messaging.module';
import { FleetService } from '../../modules/orgs/fleet.service';

/**
 * Fleet consumers (design 5.6): keep assignment status, driver online state and
 * the org_kpi_daily counters current. order.created is consumed for the
 * catalog contract but needs no action (orders are not tied to an org until assigned).
 */
@Injectable()
export class FleetConsumer implements OnModuleInit {
  constructor(
    @Inject(KAFKA_BUS) private readonly bus: KafkaBus,
    private readonly lifecycle: MessagingLifecycle,
    private readonly prisma: PrismaService,
    private readonly fleet: FleetService,
  ) {}

  onModuleInit(): void {
    this.lifecycle.registerConsumer(
      new EventConsumer({
        bus: this.bus,
        groupId: config.SERVICE_NAME,
        topics: [Topics.ORDER, Topics.TRIP, Topics.SUPPLY, Topics.PAYMENT],
        processed: this.lifecycle.processedStore(),
        logger,
        handlers: this.handlers(),
      }),
    );
  }

  handlers(): ConstructorParameters<typeof EventConsumer>[0]['handlers'] {
    return {
      'order.created': async () => undefined,
      'order.assigned': async (e) => {
        const { orderId, driverId, tripId } = e.payload;
        await this.prisma.shipmentAssignment.updateMany({
          where: { orderId, driverId, status: 'REQUESTED' },
          data: { status: 'CONFIRMED', tripId: tripId ?? null },
        });
        await this.prisma.shipmentAssignment.updateMany({
          where: { orderId, status: 'REQUESTED', NOT: { driverId } },
          data: { status: 'FAILED', failureReason: 'Order was assigned to another driver' },
        });
        for (const orgId of await this.fleet.orgIdsForDriver(driverId)) {
          await this.fleet.bumpKpi(orgId, 'assignedOrders', 1, new Date(e.occurredAt));
        }
      },
      'trip.delivered': async (e) => {
        for (const orgId of await this.fleet.orgIdsForDriver(e.payload.driverId)) {
          await this.fleet.bumpKpi(orgId, 'deliveredTrips', 1, new Date(e.occurredAt));
        }
      },
      'supply.driver_online': async (e) => {
        await this.prisma.orgDriver.updateMany({ where: { driverId: e.payload.driverId }, data: { online: true, lastSeenAt: new Date(e.payload.at) } });
      },
      'supply.driver_offline': async (e) => {
        await this.prisma.orgDriver.updateMany({ where: { driverId: e.payload.driverId }, data: { online: false, lastSeenAt: new Date(e.payload.at) } });
      },
      'wallet.credited': async (e) => {
        for (const orgId of await this.fleet.orgIdsForDriver(e.payload.userId)) {
          await this.fleet.bumpKpi(orgId, 'revenueSantim', e.payload.amountSantim, new Date(e.occurredAt));
        }
      },
    };
  }
}
