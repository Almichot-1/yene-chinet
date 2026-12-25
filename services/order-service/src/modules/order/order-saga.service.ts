import { randomUUID } from 'crypto';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { OrderStatus } from '@yc/contracts';
import type { EventEnvelope } from '@yc/events';
import { Outbox } from '@yc/kafka-kit';
import { config } from '../../config';
import { ServiceClients } from '../../infra/clients';
import { logger } from '../../infra/messaging.module';
import { PrismaService, Tx } from '../../infra/prisma.service';
import { ContractService } from './contract.service';
import { OrderTransitions } from './order-transitions';
import { OrderTimers, TimerKind } from './order-timers.service';
import { cancelledPayload, matchingRequestedPayload } from './order.service';
import type { OrderRecord } from './order.view';

const S = OrderStatus;
const SYSTEM = { role: 'SYSTEM' as const };

/**
 * Order and Pricing runs the order saga (design 6.4 "Saga (orchestrated)", 6.5) and reacts to
 * events. Every handler is idempotent: it checks the current state and does nothing when the
 * order has already moved on (the consumer also de-duplicates by eventId).
 */
@Injectable()
export class OrderSagaService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transitions: OrderTransitions,
    private readonly timers: OrderTimers,
    private readonly clients: ServiceClients,
    private readonly contracts: ContractService,
    private readonly outbox: Outbox,
  ) {}

  onModuleInit(): void {
    this.timers.setHandler((kind, orderId) => this.onTimer(kind, orderId));
  }

  private async withOrder(orderId: string, fn: (tx: Tx, order: OrderRecord) => Promise<void>): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const order = (await tx.order.findUnique({ where: { id: orderId } })) as OrderRecord | null;
      if (!order) {
        logger.warn({ orderId }, 'Event for unknown order ignored');
        return;
      }
      await fn(tx, order);
    });
  }

  // ------------------------------------------------------------------ payment

  async onPaymentSucceeded(e: EventEnvelope<'payment.succeeded'>): Promise<void> {
    const { orderId, paymentId, amountSantim } = e.payload;
    await this.withOrder(orderId, async (tx, order) => {
      if (order.totalSantim != null && amountSantim !== order.totalSantim) {
        logger.error({ orderId, amountSantim, totalSantim: order.totalSantim }, 'payment.succeeded amount differs from the order quote');
      }
      if (order.status === S.CANCELLED) {
        // Pending-payment gap (old auto-refund rule): money settled on a cancelled order.
        await tx.order.update({ where: { id: orderId }, data: { paid: true, paymentId } });
        const paidOrder = { ...order, paid: true, paymentId };
        await this.outboxRefundForCancelled(tx, paidOrder, e.eventId);
        return;
      }
      if (order.status === S.QUOTED) {
        // Paid without POST /orders/:id/checkout (client called POST /payments/checkout {orderId}
        // directly) or the webhook beat checkout's commit: record QUOTED -> AWAITING_PAYMENT first,
        // then AWAITING_PAYMENT -> SEARCHING below, so history shows the full path.
        await this.transitions.apply(tx, order, S.AWAITING_PAYMENT, { role: 'CUSTOMER', id: order.customerId }, { eventId: e.eventId, data: { paymentId, checkoutAt: new Date() } });
      }
      if (order.status !== S.AWAITING_PAYMENT) return; // already SEARCHING or later
      const paid = { ...order, paid: true, paymentId };
      await this.transitions.apply(tx, order, S.SEARCHING, SYSTEM, {
        eventId: e.eventId,
        reason: 'Payment confirmed',
        data: { paid: true, paymentId },
        events: [{ type: 'order.matching_requested', payload: matchingRequestedPayload(paid) }],
      });
    });
  }

  private async outboxRefundForCancelled(tx: Tx, order: OrderRecord, eventId: string) {
    await tx.orderStatusHistory.create({
      data: { orderId: order.id, fromStatus: S.CANCELLED, toStatus: S.CANCELLED, actorRole: 'SYSTEM', reason: 'Payment settled after cancel; refund requested', eventId },
    });
    await this.outbox.add(tx, 'order.cancelled', cancelledPayload(order, order.cancelReason ?? 'Paid after cancellation', true), { aggregateId: order.id, aggregateType: 'order', causationId: eventId });
    await this.outbox.add(tx, 'order.refund_requested', { orderId: order.id, paymentId: order.paymentId, amountSantim: order.totalSantim, reason: 'Paid after cancellation' }, { aggregateId: order.id, aggregateType: 'order', causationId: eventId });
  }

  async onPaymentFailed(e: EventEnvelope<'payment.failed'>): Promise<void> {
    // The order stays AWAITING_PAYMENT; the customer can retry checkout (CONVENTIONS 6 step 3).
    await this.withOrder(e.payload.orderId, async (tx, order) => {
      if (order.status !== S.AWAITING_PAYMENT) return;
      await tx.orderStatusHistory.create({
        data: { orderId: order.id, fromStatus: order.status, toStatus: order.status, actorRole: 'SYSTEM', reason: `Payment failed: ${e.payload.reason ?? 'unknown'}`, eventId: e.eventId },
      });
    });
  }

  async onPaymentRefunded(e: EventEnvelope<'payment.refunded'>): Promise<void> {
    if (!e.payload.orderId) return;
    await this.withOrder(e.payload.orderId, async (tx, order) => {
      if (order.status !== S.REFUND_PENDING) return;
      await this.transitions.apply(tx, order, S.REFUNDED, SYSTEM, { eventId: e.eventId, reason: `Refunded ${e.payload.amountSantim} santim` });
    });
  }

  // ------------------------------------------------------------------ matching

  async onOfferAccepted(e: EventEnvelope<'matching.offer_accepted'>): Promise<void> {
    const { orderId, driverId, vehicleId } = e.payload;
    await this.withOrder(orderId, async (tx, order) => {
      if (order.status !== S.SEARCHING) {
        logger.warn({ orderId, status: order.status }, 'offer_accepted for an order that is not SEARCHING — ignored');
        return;
      }
      const tripId = randomUUID(); // Trip creates the trip with this id (CONVENTIONS 6 step 4)
      const fromFleet = order.preferredDriverId && order.preferredDriverId === driverId;
      const orgId = fromFleet ? order.orgId : null;
      await this.transitions.apply(tx, order, S.ASSIGNED, SYSTEM, {
        eventId: e.eventId,
        reason: `Driver ${driverId} accepted offer ${e.payload.offerId}`,
        data: { driverId, vehicleId: vehicleId ?? (fromFleet ? order.preferredVehicleId : null), tripId, assignedAt: new Date(), orgId },
        events: [{ type: 'order.assigned', payload: { orderId, driverId, tripId, vehicleId: vehicleId ?? null, customerId: order.customerId, orgId } }],
      });
    });
  }

  async onOfferExhausted(e: EventEnvelope<'matching.offer_exhausted'>): Promise<void> {
    await this.withOrder(e.payload.orderId, async (tx, order) => {
      if (order.status !== S.SEARCHING) return;
      await this.transitions.apply(tx, order, S.NO_DRIVER, SYSTEM, { eventId: e.eventId, reason: `No driver after ${e.payload.attempts} batches` });
    });
  }

  // ------------------------------------------------------------------ trip

  async onTripPickedUp(e: EventEnvelope<'trip.picked_up'>): Promise<void> {
    await this.withOrder(e.payload.orderId, async (tx, order) => {
      if (order.status !== S.ASSIGNED) return;
      const at = e.payload.at ?? e.occurredAt;
      await this.transitions.apply(tx, order, S.PICKED_UP, SYSTEM, {
        eventId: e.eventId,
        reason: 'Pickup proof and customer confirmation',
        data: { pickedUpAt: new Date(at) },
        events: [{ type: 'order.picked_up', payload: { orderId: order.id, tripId: e.payload.tripId, at } }],
      });
      await this.transitions.apply(tx, order, S.IN_TRANSIT, SYSTEM, { eventId: e.eventId, reason: 'Truck moves' });
    });
  }

  async onTripDelivered(e: EventEnvelope<'trip.delivered'>): Promise<void> {
    let delivered = false;
    await this.withOrder(e.payload.orderId, async (tx, order) => {
      if (order.status !== S.IN_TRANSIT && order.status !== S.PICKED_UP) return;
      const at = e.payload.at ?? e.occurredAt;
      await this.transitions.apply(tx, order, S.DELIVERED, SYSTEM, {
        eventId: e.eventId,
        reason: 'Delivery proof and customer confirmation',
        data: { deliveredAt: new Date(at) },
        events: [{ type: 'order.delivered', payload: { orderId: order.id, tripId: e.payload.tripId, at } }],
      });
      delivered = true;
    });
    if (delivered) {
      await this.timers.schedule('complete-after-delivery', e.payload.orderId, new Date(Date.now() + config.DISPUTE_WINDOW_HOURS * 3_600_000));
      // Final contract with the delivery timeline (old: regenerated on customer confirm).
      this.contracts.generateInBackground(e.payload.orderId);
    }
  }

  /** Driver cancel before pickup puts the order back to SEARCHING (design 6.5 step 5). */
  async onTripCancelled(e: EventEnvelope<'trip.cancelled'>): Promise<void> {
    const orderId = e.payload.orderId ?? (await this.orderIdForTrip(e.payload.tripId));
    if (!orderId) return;
    await this.rematch(orderId, e.eventId, `Trip cancelled by ${e.payload.cancelledBy ?? 'driver'}: ${e.payload.reason ?? 'no reason'}`, e.payload.tripId);
  }

  /** Trip failed: before pickup -> re-match; after pickup -> DISPUTED for an admin decision. */
  async onTripFailed(e: EventEnvelope<'trip.failed'>): Promise<void> {
    const orderId = e.payload.orderId ?? (await this.orderIdForTrip(e.payload.tripId));
    if (!orderId) return;
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) return;
    if (order.status === S.ASSIGNED) {
      await this.rematch(orderId, e.eventId, `Trip failed: ${e.payload.reason ?? 'no reason'}`, e.payload.tripId);
      return;
    }
    if (order.status === S.IN_TRANSIT) {
      await this.withOrder(orderId, async (tx, fresh) => {
        if (fresh.status !== S.IN_TRANSIT) return;
        await this.transitions.apply(tx, fresh, S.DISPUTED, SYSTEM, { eventId: e.eventId, reason: `Trip failed in transit: ${e.payload.reason ?? 'no reason'}` });
      });
      return;
    }
    if (order.status === S.PICKED_UP) {
      await this.withOrder(orderId, async (tx, fresh) => {
        if (fresh.status !== S.PICKED_UP) return;
        await this.transitions.apply(tx, fresh, S.DISPUTED, SYSTEM, { eventId: e.eventId, reason: `Trip failed after pickup: ${e.payload.reason ?? 'no reason'}` });
      });
    }
  }

  private async rematch(orderId: string, eventId: string, reason: string, tripId: string) {
    await this.withOrder(orderId, async (tx, order) => {
      if (order.status !== S.ASSIGNED || (order.tripId && order.tripId !== tripId)) return;
      const cleared = { ...order, driverId: null, vehicleId: null, tripId: null } as OrderRecord;
      await this.transitions.apply(tx, order, S.SEARCHING, SYSTEM, {
        eventId,
        reason,
        data: { driverId: null, vehicleId: null, tripId: null, assignedAt: null, customerConfirmedPickupAt: null },
        events: [{ type: 'order.matching_requested', payload: matchingRequestedPayload(cleared) }],
      });
    });
  }

  private async orderIdForTrip(tripId: string): Promise<string | null> {
    const o = await this.prisma.order.findFirst({ where: { tripId }, select: { id: true } });
    return o?.id ?? null;
  }

  // ------------------------------------------------------------------ disputes

  async onDisputeOpened(e: EventEnvelope<'admin.dispute_opened'>): Promise<void> {
    await this.withOrder(e.payload.orderId, async (tx, order) => {
      if (order.status === S.DISPUTED) {
        await tx.order.update({ where: { id: order.id }, data: { disputeId: e.payload.disputeId } });
        return;
      }
      const allowed: string[] = [S.ASSIGNED, S.PICKED_UP, S.IN_TRANSIT, S.DELIVERED];
      if (!allowed.includes(order.status)) {
        logger.warn({ orderId: order.id, status: order.status }, 'dispute_opened for an order that cannot be disputed — ignored');
        return;
      }
      await this.transitions.apply(tx, order, S.DISPUTED, SYSTEM, { eventId: e.eventId, reason: `Dispute ${e.payload.disputeId} opened`, data: { disputeId: e.payload.disputeId } });
    });
  }

  async onDisputeResolved(e: EventEnvelope<'admin.dispute_resolved'>): Promise<void> {
    await this.withOrder(e.payload.orderId, async (tx, order) => {
      if (order.status !== S.DISPUTED) return;
      const { decision, refundSantim, disputeId } = e.payload;
      if (decision === 'REFUND_CUSTOMER' || decision === 'PARTIAL') {
        await this.transitions.apply(tx, order, S.REFUND_PENDING, SYSTEM, {
          eventId: e.eventId,
          reason: `Dispute ${disputeId} resolved: ${decision}`,
          events: [{ type: 'order.refund_requested', payload: { orderId: order.id, paymentId: order.paymentId, amountSantim: refundSantim, reason: `Dispute ${decision}` } }],
        });
      } else {
        await this.transitions.apply(tx, order, S.COMPLETED, SYSTEM, {
          eventId: e.eventId,
          reason: `Dispute ${disputeId} resolved: ${decision}`,
          data: { completedAt: new Date() },
          events: [{ type: 'order.completed', payload: { orderId: order.id, driverId: order.driverId ?? '', customerId: order.customerId, totalSantim: order.totalSantim ?? 0 } }],
        });
      }
    });
  }

  // ------------------------------------------------------------------ timers

  async onTimer(kind: TimerKind, orderId: string): Promise<void> {
    const now = new Date();
    if (kind === 'quote-expiry') {
      await this.withOrder(orderId, async (tx, order) => {
        if ((order.status !== S.DRAFT && order.status !== S.QUOTED) || !order.expiresAt || order.expiresAt > now) return;
        await this.transitions.apply(tx, order, S.CANCELLED, SYSTEM, {
          reason: 'Quote expired (24 h)',
          data: { cancelledAt: now, cancelReason: 'Quote expired' },
          events: [{ type: 'order.cancelled', payload: cancelledPayload(order, 'Quote expired', false) }],
        });
      });
    } else if (kind === 'unpaid-expiry') {
      await this.withOrder(orderId, async (tx, order) => {
        if (order.status !== S.AWAITING_PAYMENT || !order.checkoutAt) return;
        if (order.checkoutAt.getTime() + config.UNPAID_TIMEOUT_MINUTES * 60_000 > now.getTime()) return;
        await this.transitions.apply(tx, order, S.CANCELLED, SYSTEM, {
          reason: `Unpaid after ${config.UNPAID_TIMEOUT_MINUTES} minutes`,
          data: { cancelledAt: now, cancelReason: 'Payment timeout' },
          events: [{ type: 'order.cancelled', payload: cancelledPayload(order, 'Payment timeout', false) }],
        });
      });
    } else if (kind === 'complete-after-delivery') {
      await this.withOrder(orderId, async (tx, order) => {
        if (order.status !== S.DELIVERED || !order.deliveredAt) return; // disputed orders are skipped
        if (order.deliveredAt.getTime() + config.DISPUTE_WINDOW_HOURS * 3_600_000 > now.getTime()) return;
        await this.transitions.apply(tx, order, S.COMPLETED, SYSTEM, {
          reason: 'Dispute window passed',
          data: { completedAt: now },
          events: [{ type: 'order.completed', payload: { orderId: order.id, driverId: order.driverId ?? '', customerId: order.customerId, totalSantim: order.totalSantim ?? 0 } }],
        });
      });
    } else if (kind === 'scheduled-fallback') {
      // Old T-30 min emergency fallback: one automatic re-match for a scheduled order nobody reserved.
      const reason = 'Scheduled emergency fallback';
      const already = await this.prisma.orderStatusHistory.count({ where: { orderId, reason } });
      if (already > 0) return;
      await this.withOrder(orderId, async (tx, order) => {
        if (order.status !== S.NO_DRIVER || order.scheduleType !== 'scheduled' || !order.pickupSchedule) return;
        if (order.pickupSchedule <= now) return;
        await this.transitions.apply(tx, order, S.SEARCHING, SYSTEM, {
          reason,
          events: [{ type: 'order.matching_requested', payload: matchingRequestedPayload(order) }],
        });
      });
    } else if (kind === 'scheduled-reminder') {
      const order = await this.prisma.order.findUnique({ where: { id: orderId } });
      if (!order || order.reminderSentAt || order.scheduleType !== 'scheduled') return;
      const active: string[] = [S.SEARCHING, S.ASSIGNED, S.AWAITING_PAYMENT, S.QUOTED];
      if (!active.includes(order.status)) return;
      const recipients = [order.customerId, ...(order.driverId ? [order.driverId] : [])];
      for (const userId of recipients) {
        await this.clients.notification
          .post('/internal/notifications', {
            templateKey: 'scheduled_reminder',
            userId,
            channels: ['in_app', 'push'],
            data: { orderId: order.id, requestNo: order.requestNo, pickupSchedule: order.pickupSchedule?.toISOString() },
          })
          .catch((err) => logger.warn({ orderId, err: err?.message }, 'Scheduled reminder not sent'));
      }
      await this.prisma.order.update({ where: { id: orderId }, data: { reminderSentAt: now } });
    }
  }
}
