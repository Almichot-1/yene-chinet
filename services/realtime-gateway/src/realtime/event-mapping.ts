import { AnyEventEnvelope, RealtimeEvents, Rooms } from '@yc/events';

/** What the gateway knows about an order from earlier events or a lookup. */
export interface OrderInfo {
  customerId?: string | null;
  driverId?: string | null;
  orgId?: string | null;
  pickup?: unknown;
  dropoff?: unknown;
}

export interface OutboundMessage {
  rooms: string[];
  event: string;
  payload: Record<string, unknown>;
  /** Stable id for the socket message (`eventId` in RealtimeMessage). */
  messageId: string;
  /** When set, the message is skipped if this key was already pushed (offers). */
  dedupeKey?: string;
}

/** Order status implied by each order/matching event (design 7.2). */
export function orderStatusFor(e: AnyEventEnvelope): string | null {
  switch (e.eventType) {
    case 'order.created':
      return 'QUOTED';
    case 'order.matching_requested':
      return 'SEARCHING';
    case 'order.assigned':
      return 'ASSIGNED';
    case 'order.picked_up':
      return 'IN_TRANSIT';
    case 'order.delivered':
      return 'DELIVERED';
    case 'order.completed':
      return 'COMPLETED';
    case 'order.cancelled':
      return e.payload.refundNeeded ? 'REFUND_PENDING' : 'CANCELLED';
    case 'order.refund_requested':
      return 'REFUND_PENDING';
    case 'matching.offer_exhausted':
      return 'NO_DRIVER';
    default:
      return null;
  }
}

/** Trip status implied by each trip event (design 5.9). */
export function tripStatusFor(eventType: string): string | null {
  return (
    {
      'trip.started': 'DRIVER_EN_ROUTE',
      'trip.picked_up': 'IN_TRANSIT',
      'trip.delivered': 'DELIVERED',
      'trip.cancelled': 'CANCELLED',
      'trip.failed': 'FAILED',
    } as Record<string, string>
  )[eventType] ?? null;
}

/** The order id an event refers to, used to look up OrderInfo. */
export function orderIdOf(e: AnyEventEnvelope): string | null {
  const p = e.payload as Record<string, unknown>;
  return typeof p.orderId === 'string' ? p.orderId : null;
}

/**
 * Maps a domain event to socket messages (design 5.2 room table and 8.3 event names). Pure function:
 * `info` is what the gateway knows about the order (customer, driver, org).
 */
export function mapEvent(e: AnyEventEnvelope, info: OrderInfo = {}): OutboundMessage[] {
  const out: OutboundMessage[] = [];
  const at = e.occurredAt;
  const p = e.payload as Record<string, any>;
  const id = (type: string) => `${e.eventId}:${type}`;

  const orderStatus = orderStatusFor(e);
  if (orderStatus && p.orderId) {
    const customerId = p.customerId ?? info.customerId ?? null;
    const rooms = [Rooms.order(p.orderId), ...(customerId ? [Rooms.user(customerId)] : [])];
    out.push({ rooms, event: RealtimeEvents.ORDER_STATUS, payload: { orderId: p.orderId, status: orderStatus, at }, messageId: id('order.status') });
  }

  switch (e.eventType) {
    case 'order.created':
      out.push({
        rooms: [Rooms.dispatch()],
        event: RealtimeEvents.ORDER_CREATED,
        payload: { orderId: p.orderId, customerId: p.customerId, totalSantim: p.totalSantim, requestNo: p.requestNo ?? null, at },
        messageId: id('order.created'),
      });
      break;
    case 'order.assigned':
      out.push({
        rooms: [Rooms.driver(p.driverId)],
        event: RealtimeEvents.TRIP_ASSIGNED,
        payload: { tripId: p.tripId ?? null, orderId: p.orderId, pickup: info.pickup ?? null, dropoff: info.dropoff ?? null },
        messageId: id('trip.assigned'),
      });
      break;
    case 'matching.offer_created':
      out.push({
        rooms: [Rooms.driver(p.driverId)],
        event: RealtimeEvents.OFFER_NEW,
        payload: {
          offerId: p.offerId,
          orderId: p.orderId,
          pickup: info.pickup ?? null,
          dropoff: info.dropoff ?? null,
          distanceKm: p.distanceKm ?? null,
          priceSantim: p.priceSantim ?? null,
          expiresAt: p.expiresAt,
        },
        messageId: id('offer.new'),
        dedupeKey: `offer:${p.offerId}`,
      });
      break;
    case 'payment.succeeded':
    case 'payment.failed':
    case 'payment.refunded': {
      const customerId = p.customerId ?? info.customerId ?? null;
      if (customerId) {
        const status = e.eventType === 'payment.succeeded' ? 'SUCCEEDED' : e.eventType === 'payment.failed' ? 'FAILED' : 'REFUNDED';
        out.push({
          rooms: [Rooms.user(customerId)],
          event: RealtimeEvents.PAYMENT_STATUS,
          payload: { paymentId: p.paymentId, orderId: p.orderId ?? null, status, amountSantim: p.amountSantim ?? null, reason: p.reason ?? null, at },
          messageId: id('payment.status'),
        });
      }
      break;
    }
    case 'supply.driver_online':
    case 'supply.driver_offline': {
      const online = e.eventType === 'supply.driver_online';
      const msg = { driverId: p.driverId, lat: p.position?.lat ?? null, lng: p.position?.lng ?? null, online, tripId: null, at: p.at ?? at };
      out.push({ rooms: [Rooms.dispatch()], event: RealtimeEvents.DISPATCH_DRIVER, payload: msg, messageId: id('dispatch.driver') });
      if (info.orgId) {
        out.push({ rooms: [Rooms.org(info.orgId)], event: RealtimeEvents.FLEET_DRIVER_STATUS, payload: msg, messageId: id('fleet.driver.status') });
      }
      break;
    }
    default:
      break;
  }

  const tripStatus = tripStatusFor(e.eventType);
  if (tripStatus) {
    const payload = { tripId: p.tripId, orderId: p.orderId ?? null, status: tripStatus, reason: p.reason ?? null, cancelledBy: p.cancelledBy ?? null, at };
    out.push({ rooms: [...(p.orderId ? [Rooms.order(p.orderId)] : []), Rooms.dispatch()], event: RealtimeEvents.TRIP_STATUS, payload, messageId: id('trip.status') });
    const orgId = p.orgId ?? info.orgId;
    if (orgId) out.push({ rooms: [Rooms.org(orgId)], event: RealtimeEvents.FLEET_TRIP_STATUS, payload, messageId: id('fleet.trip.status') });
  }
  return out;
}

/** Events the gateway listens to. */
export const BRIDGED_EVENT_PREFIXES = ['order.', 'matching.offer_created', 'matching.offer_exhausted', 'trip.', 'payment.', 'supply.driver_'];
export const isBridged = (eventType: string): boolean => BRIDGED_EVENT_PREFIXES.some((p) => eventType.startsWith(p));
