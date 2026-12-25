import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { santimToEtbString } from '@yc/contracts';
import { ALL_TOPICS } from '@yc/events';
import { EventConsumer, EventHandlers, KafkaBus } from '@yc/kafka-kit';
import { config } from '../../config';
import { PrismaService } from '../../infra/prisma.service';
import { KAFKA_BUS, MessagingLifecycle, logger } from '../../infra/messaging.module';
import { Upstreams } from '../../common/clients';
import { NotificationsService, SendRequest } from '../../modules/notifications/notifications.service';

const etb = (santim?: number | null) => (Number.isSafeInteger(santim) ? santimToEtbString(santim as number) : '0.00');
const shortRef = (id?: string | null) => (id ? id.slice(0, 8).toUpperCase() : '');

/**
 * Consumes all `yc.*.events` topics (design 5.11) and turns the important ones
 * into templated notifications. Handlers never throw for delivery problems:
 * a send is queued and retried on its own, so an event is not re-processed.
 */
@Injectable()
export class EventsConsumer implements OnModuleInit {
  constructor(
    @Inject(KAFKA_BUS) private readonly bus: KafkaBus,
    private readonly lifecycle: MessagingLifecycle,
    private readonly prisma: PrismaService,
    private readonly upstreams: Upstreams,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.lifecycle.registerConsumer(
      new EventConsumer({
        bus: this.bus,
        groupId: config.SERVICE_NAME,
        topics: ALL_TOPICS,
        processed: this.lifecycle.processedStore(),
        logger,
        handlers: this.handlers(),
      }),
    );
  }

  private send(req: SendRequest): Promise<void> {
    return this.notifications.sendSafe(req);
  }

  private async customerOf(orderId: string, known?: string | null): Promise<string | null> {
    if (known) return known;
    return (await this.upstreams.order(orderId))?.customerId ?? null;
  }

  handlers(): EventHandlers {
    return {
      // ---- orders and payments (customer)
      'order.created': async ({ payload: p }) => {
        await this.send({ templateKey: 'order_created', userId: p.customerId, data: { orderId: p.orderId, requestNo: p.requestNo ?? shortRef(p.orderId), totalEtb: etb(p.totalSantim) } });
      },
      'payment.succeeded': async ({ payload: p }) => {
        const customerId = await this.customerOf(p.orderId, p.customerId);
        if (customerId) await this.send({ templateKey: 'payment_received', userId: customerId, data: { orderId: p.orderId, amountEtb: etb(p.amountSantim) } });
      },
      'payment.failed': async ({ payload: p }) => {
        const customerId = await this.customerOf(p.orderId);
        if (customerId) await this.send({ templateKey: 'payment_failed', userId: customerId, data: { orderId: p.orderId } });
      },
      'payment.refunded': async ({ payload: p }) => {
        const customerId = p.orderId ? await this.customerOf(p.orderId) : null;
        if (customerId) await this.send({ templateKey: 'refund_processed', userId: customerId, data: { orderId: p.orderId, amountEtb: etb(p.amountSantim) } });
      },
      'order.cancelled': async ({ payload: p }) => {
        const customerId = await this.customerOf(p.orderId, p.customerId);
        const data = { orderId: p.orderId, orderRef: shortRef(p.orderId), refundNote: p.refundNeeded ? ' A refund is on the way.' : '' };
        if (customerId) await this.send({ templateKey: 'order_cancelled', userId: customerId, data });
        if (p.driverId) await this.send({ templateKey: 'order_cancelled', userId: p.driverId, data: { ...data, refundNote: '' } });
      },
      'matching.offer_exhausted': async ({ payload: p }) => {
        const customerId = await this.customerOf(p.orderId);
        if (customerId) await this.send({ templateKey: 'no_driver_found', userId: customerId, data: { orderId: p.orderId } });
      },
      // ---- matching and trips
      'matching.offer_created': async ({ payload: p }) => {
        await this.send({ templateKey: 'offer_new', userId: p.driverId, data: { offerId: p.offerId, orderId: p.orderId, route: 'jobRequest', expiresAt: p.expiresAt } });
      },
      'order.assigned': async ({ payload: p }) => {
        const customerId = await this.customerOf(p.orderId, p.customerId);
        if (customerId) await this.send({ templateKey: 'driver_assigned', userId: customerId, data: { orderId: p.orderId, tripId: p.tripId } });
        await this.send({ templateKey: 'job_assigned', userId: p.driverId, data: { orderId: p.orderId, tripId: p.tripId, route: 'tracking' } });
      },
      'trip.started': async ({ payload: p }) => {
        const customerId = await this.customerOf(p.orderId);
        if (customerId) await this.send({ templateKey: 'trip_started', userId: customerId, data: { orderId: p.orderId, tripId: p.tripId } });
      },
      'trip.picked_up': async ({ payload: p }) => {
        const customerId = await this.customerOf(p.orderId);
        if (customerId) await this.send({ templateKey: 'cargo_picked_up', userId: customerId, data: { orderId: p.orderId, tripId: p.tripId } });
      },
      'trip.delivered': async ({ payload: p }) => {
        const customerId = await this.customerOf(p.orderId);
        if (customerId) await this.send({ templateKey: 'trip_delivered', userId: customerId, data: { orderId: p.orderId, tripId: p.tripId } });
        await this.send({ templateKey: 'receipt_confirmed', userId: p.driverId, data: { orderId: p.orderId, tripId: p.tripId, route: 'deliveryPendingConfirmation' } });
      },
      'trip.cancelled': async ({ payload: p }) => {
        if (p.cancelledBy !== 'DRIVER' || !p.orderId) return;
        const customerId = await this.customerOf(p.orderId);
        if (customerId) await this.send({ templateKey: 'driver_cancelled', userId: customerId, data: { orderId: p.orderId, tripId: p.tripId } });
      },
      'review.created': async ({ payload: p }) => {
        await this.send({ templateKey: 'new_rating', userId: p.reviewedUserId ?? p.driverId, data: { rating: p.rating, tripId: p.tripId } });
      },
      // ---- money (always SMS)
      'wallet.credited': async ({ payload: p }) => {
        await this.send({ templateKey: 'earnings_credited', userId: p.userId, data: { amountEtb: etb(p.amountSantim), ref: p.ref } });
      },
      'withdrawal.requested': async ({ payload: p }) => {
        await this.send({ templateKey: 'withdrawal_requested', userId: p.userId, data: { withdrawalId: p.withdrawalId, amountEtb: etb(p.amountSantim) } });
      },
      'withdrawal.approved': async ({ payload: p }) => {
        await this.send({ templateKey: 'withdrawal_approved', userId: p.userId, data: { withdrawalId: p.withdrawalId, amountEtb: etb(p.amountSantim) } });
      },
      'withdrawal.paid': async ({ payload: p }) => {
        await this.send({ templateKey: 'withdrawal_paid', userId: p.userId, data: { withdrawalId: p.withdrawalId, amountEtb: etb(p.amountSantim), reference: p.reference ?? '-' } });
      },
      'withdrawal.rejected': async ({ payload: p }) => {
        await this.send({ templateKey: 'withdrawal_rejected', userId: p.userId, data: { withdrawalId: p.withdrawalId, amountEtb: etb(p.amountSantim), reason: p.reason ?? '' } });
      },
      'supply.agent_commission_created': async ({ payload: p }) => {
        await this.send({ templateKey: 'commission_created', userId: p.agentUserId, data: { amountEtb: etb(p.amountSantim), driverId: p.driverId } });
      },
      // ---- KYC
      'supply.kyc_submitted': async ({ payload: p }) => {
        await this.send({ templateKey: 'kyc_submitted', userId: p.ownerId, data: { caseId: p.caseId, type: p.type } });
      },
      'supply.kyc_approved': async ({ payload: p }) => {
        await this.send({ templateKey: 'kyc_approved', userId: p.ownerId, data: { caseId: p.caseId, type: p.type } });
      },
      'supply.kyc_rejected': async ({ payload: p }) => {
        if (p.ownerId) await this.send({ templateKey: 'kyc_rejected', userId: p.ownerId, data: { caseId: p.caseId, reasonCode: p.reasonCode } });
      },
      // ---- fleet
      'fleet.org_verified': async ({ payload: p }) => {
        const org = await this.upstreams.org(p.orgId);
        if (org?.ownerUserId) await this.send({ templateKey: 'org_verified', userId: org.ownerUserId, data: { orgId: p.orgId } });
      },
      // ---- disputes
      'admin.dispute_opened': async ({ payload: p }) => {
        await this.send({ templateKey: 'dispute_opened', userId: p.openedBy, data: { disputeId: p.disputeId, orderId: p.orderId, orderRef: shortRef(p.orderId) } });
      },
      'admin.dispute_resolved': async ({ payload: p }) => {
        const order = await this.upstreams.order(p.orderId);
        const data = { disputeId: p.disputeId, orderId: p.orderId, orderRef: shortRef(p.orderId), decision: p.decision.replace(/_/g, ' ').toLowerCase() };
        for (const userId of new Set([order?.customerId, order?.driverId].filter(Boolean) as string[])) {
          await this.send({ templateKey: 'dispute_resolved', userId, data });
        }
      },
      // ---- preference sync (customer language / notifications switch)
      'customer.profile_updated': async ({ payload: p }) => {
        if (!p.changedFields.some((f) => f === 'preferredLanguage' || f === 'notificationsEnabled')) return;
        const profile = await this.upstreams.customerProfile(p.userId);
        if (!profile) return;
        const update = {
          ...(profile.preferredLanguage ? { language: profile.preferredLanguage } : {}),
          ...(typeof profile.notificationsEnabled === 'boolean' ? { notificationsEnabled: profile.notificationsEnabled } : {}),
        };
        await this.prisma.preference.upsert({ where: { userId: p.userId }, create: { userId: p.userId, ...update }, update });
      },
    };
  }
}
