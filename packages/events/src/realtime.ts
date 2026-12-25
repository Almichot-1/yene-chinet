/**
 * Realtime (Socket.IO) contract — design Sections 5.2 and 8.3.
 * Every server event body is wrapped as { eventId, type, timestamp, payload }.
 */
export const RealtimeEvents = {
  OFFER_NEW: 'offer.new',
  OFFER_CANCELLED: 'offer.cancelled',
  TRIP_ASSIGNED: 'trip.assigned',
  ORDER_STATUS: 'order.status',
  TRIP_LOCATION: 'trip.location',
  TRIP_STATUS: 'trip.status',
  DISPATCH_DRIVER: 'dispatch.driver',
  DRIVER_LOCATION: 'driver.location',
  ORDER_CREATED: 'order.created',
  NOTIFICATION_NEW: 'notification.new',
  PAYMENT_STATUS: 'payment.status',
  FLEET_TRIP_STATUS: 'fleet.trip.status',
  FLEET_DRIVER_STATUS: 'fleet.driver.status',
  /** client -> server */
  SUBSCRIBE_ORDER: 'subscribe.order',
  UNSUBSCRIBE_ORDER: 'unsubscribe.order',
} as const;

export type RealtimeEvent = (typeof RealtimeEvents)[keyof typeof RealtimeEvents];

export const Rooms = {
  user: (userId: string) => `user:${userId}`,
  order: (orderId: string) => `order:${orderId}`,
  driver: (driverId: string) => `driver:${driverId}`,
  dispatch: () => 'dispatch',
  org: (orgId: string) => `org:${orgId}`,
};

export interface RealtimeMessage<P = unknown> {
  eventId: string;
  type: RealtimeEvent | string;
  timestamp: string;
  payload: P;
}

/** Body of POST /internal/realtime/emit on the Realtime Gateway. */
export interface RealtimeEmitRequest<P = unknown> {
  rooms: string[];
  event: RealtimeEvent | string;
  payload: P;
}
