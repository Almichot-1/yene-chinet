import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { EventConsumer, EventHandlers, KafkaBus } from '@yc/kafka-kit';
import { Topics } from '@yc/events';
import { config } from '../../config';
import { KAFKA_BUS, MessagingLifecycle, logger } from '../../infra/messaging.module';
import { PrismaService } from '../../infra/prisma.service';
import { DriverService } from '../../modules/driver/driver.service';
import { PresenceService } from '../../modules/driver/presence.service';
import { AgentService } from '../../modules/agent/agent.service';
import { KycService } from '../../modules/kyc/kyc.service';

/**
 * Consumes (design 5.5 + CONVENTIONS §5): identity.user.registered, identity.user.suspended,
 * fleet.org_verified, fleet.driver_attached, order.assigned, trip.delivered,
 * trip.cancelled, trip.failed, review.created, rating.updated.
 */
@Injectable()
export class SupplyEventHandlers {
  constructor(
    private readonly prisma: PrismaService,
    private readonly drivers: DriverService,
    private readonly agents: AgentService,
    private readonly presence: PresenceService,
    private readonly kyc: KycService,
  ) {}

  handlers(): EventHandlers {
    return {
      'identity.user.registered': async (e) => {
        const p = e.payload;
        if (p.role === 'DRIVER') await this.drivers.ensureDriver(p.userId, { fullName: p.fullName ?? '' });
        if (p.role === 'AGENT') await this.agents.ensureAgent(p.userId, p.fullName ?? '');
      },
      'identity.user.suspended': async (e) => {
        const id = e.payload.userId;
        const d = await this.prisma.driver.findUnique({ where: { id }, select: { id: true } });
        if (d) {
          await this.prisma.driver.update({ where: { id }, data: { approvalStatus: 'SUSPENDED', isEligibleForMatching: false } });
          await this.presence.forceOffline(id, 'ACCOUNT_SUSPENDED');
        }
        await this.prisma.agent.updateMany({ where: { id }, data: { status: 'SUSPENDED', online: false } });
      },
      // Org truck KYC trigger: open a registration case for each unverified org truck that has a document.
      'fleet.org_verified': async (e) => {
        const orgId = e.payload.orgId;
        const trucks = await this.prisma.vehicle.findMany({ where: { orgId, verificationStatus: 'PENDING', ownerDriverId: { not: null } }, include: { documents: true } });
        for (const v of trucks) {
          const docs = v.documents.filter((d) => ['VEHICLE_REGISTRATION', 'VEHICLE_OWNERSHIP', 'VEHICLE_INSPECTION'].includes(d.type) && d.status === 'PENDING');
          if (!docs.length || !v.ownerDriverId) continue;
          try {
            await this.kyc.open({ type: 'VEHICLE_REGISTRATION', ownerType: 'DRIVER', ownerId: v.ownerDriverId, vehicleId: v.id, documentIds: docs.map((d) => d.id), openedBy: e.payload.verifiedBy ?? v.ownerDriverId, openedByRole: 'SYSTEM', notes: `Org ${orgId} verified` });
          } catch (err: any) {
            logger.info({ vehicleId: v.id, err: err?.message }, 'Org truck case not opened');
          }
        }
      },
      'fleet.driver_attached': async (e) => {
        await this.drivers.ensureDriver(e.payload.driverId);
        await this.prisma.driver.update({ where: { id: e.payload.driverId }, data: { orgId: e.payload.orgId } });
      },
      'order.assigned': async (e) => {
        const p = e.payload;
        await this.prisma.driver.updateMany({
          where: { id: p.driverId },
          data: { activeTripId: p.tripId ?? null, activeOrderId: p.orderId, acceptedJobs: { increment: 1 } },
        });
        await this.presence.unlock(p.driverId, p.orderId).catch(() => undefined);
      },
      'trip.delivered': async (e) => {
        const p = e.payload;
        await this.prisma.driver.updateMany({
          where: { id: p.driverId },
          data: { completedTrips: { increment: 1 }, lastTripEndedAt: new Date(e.occurredAt) },
        });
        await this.prisma.driver.updateMany({ where: { id: p.driverId, OR: [{ activeTripId: p.tripId }, { activeOrderId: p.orderId }] }, data: { activeTripId: null, activeOrderId: null } });
      },
      'trip.cancelled': async (e) => this.endTrip(e.payload, (e.payload as any).cancelledBy === 'DRIVER', e.occurredAt),
      'trip.failed': async (e) => this.endTrip(e.payload, false, e.occurredAt),
      'review.created': async (e) => {
        const p = e.payload;
        if (p.reviewedUserId && p.reviewedUserId !== p.driverId) return; // customer was rated
        const d = await this.prisma.driver.findUnique({ where: { id: p.driverId }, select: { ratingAvg: true, ratingCount: true } });
        if (!d) return;
        const count = d.ratingCount + 1;
        await this.prisma.driver.update({ where: { id: p.driverId }, data: { ratingCount: count, ratingAvg: Number(((d.ratingAvg * d.ratingCount + p.rating) / count).toFixed(2)) } });
      },
      // Authoritative rating summary from Trip: overwrite the cache.
      'rating.updated': async (e) => {
        const p = e.payload;
        if (p.ratingCount === undefined) return;
        await this.prisma.driver.updateMany({ where: { id: p.driverId }, data: { ratingAvg: p.rating, ratingCount: p.ratingCount } });
      },
    };
  }

  private async endTrip(p: { tripId: string; orderId?: string; driverId?: string }, byDriver: boolean, at: string) {
    const where = p.driverId ? { id: p.driverId } : { activeTripId: p.tripId };
    const drivers = await this.prisma.driver.findMany({ where, select: { id: true, activeTripId: true, activeOrderId: true } });
    for (const d of drivers) {
      const current = d.activeTripId === p.tripId || (p.orderId && d.activeOrderId === p.orderId);
      await this.prisma.driver.update({
        where: { id: d.id },
        data: {
          ...(current ? { activeTripId: null, activeOrderId: null, lastTripEndedAt: new Date(at) } : {}),
          ...(byDriver ? { cancelledTrips: { increment: 1 } } : {}),
        },
      });
    }
  }
}

@Injectable()
export class SupplyConsumer implements OnModuleInit {
  constructor(
    @Inject(KAFKA_BUS) private readonly bus: KafkaBus,
    private readonly lifecycle: MessagingLifecycle,
    private readonly handlers: SupplyEventHandlers,
  ) {}

  onModuleInit(): void {
    this.lifecycle.registerConsumer(
      new EventConsumer({
        bus: this.bus,
        groupId: config.SERVICE_NAME,
        topics: [Topics.IDENTITY, Topics.FLEET, Topics.ORDER, Topics.TRIP],
        handlers: this.handlers.handlers(),
        processed: this.lifecycle.processedStore(),
        logger,
      }),
    );
  }
}
