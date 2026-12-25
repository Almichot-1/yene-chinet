import { Topics, Topic } from './topics';

/**
 * Event catalog (design Sections 5.x "Publishes" and 6.2).
 * Event names are facts in the past tense. Payloads carry IDs and small data.
 * Money is always integer santim.
 */
export const EventTypes = {
  // Identity
  IDENTITY_USER_REGISTERED: 'identity.user.registered',
  IDENTITY_USER_SUSPENDED: 'identity.user.suspended',
  IDENTITY_ROLES_CHANGED: 'identity.roles_changed',
  IDENTITY_OTP_SENT: 'identity.otp_sent',
  // Customer
  CUSTOMER_PROFILE_UPDATED: 'customer.profile_updated',
  // Supply
  SUPPLY_DRIVER_REGISTERED: 'supply.driver_registered',
  SUPPLY_DRIVER_ONLINE: 'supply.driver_online',
  SUPPLY_DRIVER_OFFLINE: 'supply.driver_offline',
  SUPPLY_KYC_SUBMITTED: 'supply.kyc_submitted',
  SUPPLY_KYC_APPROVED: 'supply.kyc_approved',
  SUPPLY_KYC_REJECTED: 'supply.kyc_rejected',
  SUPPLY_AGENT_COMMISSION_CREATED: 'supply.agent_commission_created',
  // Fleet
  FLEET_ORG_VERIFIED: 'fleet.org_verified',
  FLEET_ASSIGNMENT_CREATED: 'fleet.assignment_created',
  FLEET_DRIVER_ATTACHED: 'fleet.driver_attached',
  // Order and Pricing
  ORDER_CREATED: 'order.created',
  ORDER_MATCHING_REQUESTED: 'order.matching_requested',
  ORDER_ASSIGNED: 'order.assigned',
  ORDER_PICKED_UP: 'order.picked_up',
  ORDER_DELIVERED: 'order.delivered',
  ORDER_COMPLETED: 'order.completed',
  ORDER_CANCELLED: 'order.cancelled',
  ORDER_REFUND_REQUESTED: 'order.refund_requested',
  PRICING_CATALOG_PUBLISHED: 'pricing.catalog_published',
  // Matching
  MATCHING_OFFER_CREATED: 'matching.offer_created',
  MATCHING_OFFER_ACCEPTED: 'matching.offer_accepted',
  MATCHING_OFFER_REJECTED: 'matching.offer_rejected',
  MATCHING_OFFER_EXHAUSTED: 'matching.offer_exhausted',
  // Trip and Tracking
  TRIP_STARTED: 'trip.started',
  TRIP_PICKED_UP: 'trip.picked_up',
  TRIP_DELIVERED: 'trip.delivered',
  TRIP_CANCELLED: 'trip.cancelled',
  TRIP_FAILED: 'trip.failed',
  REVIEW_CREATED: 'review.created',
  RATING_UPDATED: 'rating.updated',
  // Payment and Wallet
  PAYMENT_INITIATED: 'payment.initiated',
  PAYMENT_SUCCEEDED: 'payment.succeeded',
  PAYMENT_FAILED: 'payment.failed',
  PAYMENT_REFUNDED: 'payment.refunded',
  WALLET_CREDITED: 'wallet.credited',
  WITHDRAWAL_REQUESTED: 'withdrawal.requested',
  WITHDRAWAL_APPROVED: 'withdrawal.approved',
  WITHDRAWAL_PAID: 'withdrawal.paid',
  WITHDRAWAL_REJECTED: 'withdrawal.rejected',
  // Notification
  NOTIFICATION_SENT: 'notification.sent',
  NOTIFICATION_FAILED: 'notification.failed',
  // Admin and Trust
  ADMIN_DISPUTE_OPENED: 'admin.dispute_opened',
  ADMIN_DISPUTE_RESOLVED: 'admin.dispute_resolved',
  ADMIN_ACTION_PERFORMED: 'admin.action_performed',
  ADMIN_SETTINGS_CHANGED: 'admin.settings_changed',
} as const;

export type EventType = (typeof EventTypes)[keyof typeof EventTypes];

/** Which topic each event is published on. */
export const EVENT_TOPIC: Record<EventType, Topic> = {
  'identity.user.registered': Topics.IDENTITY,
  'identity.user.suspended': Topics.IDENTITY,
  'identity.roles_changed': Topics.IDENTITY,
  'identity.otp_sent': Topics.IDENTITY,
  'customer.profile_updated': Topics.CUSTOMER,
  'supply.driver_registered': Topics.SUPPLY,
  'supply.driver_online': Topics.SUPPLY,
  'supply.driver_offline': Topics.SUPPLY,
  'supply.kyc_submitted': Topics.SUPPLY,
  'supply.kyc_approved': Topics.SUPPLY,
  'supply.kyc_rejected': Topics.SUPPLY,
  'supply.agent_commission_created': Topics.SUPPLY,
  'fleet.org_verified': Topics.FLEET,
  'fleet.assignment_created': Topics.FLEET,
  'fleet.driver_attached': Topics.FLEET,
  'order.created': Topics.ORDER,
  'order.matching_requested': Topics.ORDER,
  'order.assigned': Topics.ORDER,
  'order.picked_up': Topics.ORDER,
  'order.delivered': Topics.ORDER,
  'order.completed': Topics.ORDER,
  'order.cancelled': Topics.ORDER,
  'order.refund_requested': Topics.ORDER,
  'pricing.catalog_published': Topics.ORDER,
  'matching.offer_created': Topics.MATCHING,
  'matching.offer_accepted': Topics.MATCHING,
  'matching.offer_rejected': Topics.MATCHING,
  'matching.offer_exhausted': Topics.MATCHING,
  'trip.started': Topics.TRIP,
  'trip.picked_up': Topics.TRIP,
  'trip.delivered': Topics.TRIP,
  'trip.cancelled': Topics.TRIP,
  'trip.failed': Topics.TRIP,
  'review.created': Topics.TRIP,
  'rating.updated': Topics.TRIP,
  'payment.initiated': Topics.PAYMENT,
  'payment.succeeded': Topics.PAYMENT,
  'payment.failed': Topics.PAYMENT,
  'payment.refunded': Topics.PAYMENT,
  'wallet.credited': Topics.PAYMENT,
  'withdrawal.requested': Topics.PAYMENT,
  'withdrawal.approved': Topics.PAYMENT,
  'withdrawal.paid': Topics.PAYMENT,
  'withdrawal.rejected': Topics.PAYMENT,
  'notification.sent': Topics.NOTIFICATION,
  'notification.failed': Topics.NOTIFICATION,
  'admin.dispute_opened': Topics.ADMIN,
  'admin.dispute_resolved': Topics.ADMIN,
  'admin.action_performed': Topics.ADMIN,
  'admin.settings_changed': Topics.ADMIN,
};

export const topicFor = (eventType: EventType): Topic => EVENT_TOPIC[eventType];

export interface GeoPoint {
  lat: number;
  lng: number;
}

/** Payload types. Fields from the "Key payload fields" column of Section 6.2 are required. */
export interface EventPayloads {
  'identity.user.registered': { userId: string; role: string; phone: string; locale?: string; fullName?: string; email?: string | null };
  'identity.user.suspended': { userId: string; reason?: string };
  'identity.roles_changed': { userId: string; oldRole: string; newRole: string };
  'identity.otp_sent': { userId?: string; phone: string; purpose: string; code?: never };
  'customer.profile_updated': { customerId: string; userId: string; changedFields: string[] };
  'supply.driver_registered': { driverId: string; userId: string; agentId?: string | null };
  'supply.driver_online': { driverId: string; at: string; position?: GeoPoint | null };
  'supply.driver_offline': { driverId: string; at: string; position?: GeoPoint | null };
  'supply.kyc_submitted': { caseId: string; type: string; ownerId: string };
  'supply.kyc_approved': { caseId: string; type: string; ownerId: string; decidedBy: string; agentId?: string | null };
  'supply.kyc_rejected': { caseId: string; type?: string; ownerId?: string; reasonCode: string };
  'supply.agent_commission_created': { commissionId: string; agentId: string; agentUserId: string; driverId: string; amountSantim: number };
  'fleet.org_verified': { orgId: string; verifiedBy?: string };
  'fleet.assignment_created': { assignmentId?: string; orderId: string; driverId: string; truckId: string; orgId: string };
  'fleet.driver_attached': { orgId: string; driverId: string };
  'order.created': { orderId: string; customerId: string; totalSantim: number; requestNo?: string };
  'order.matching_requested': {
    orderId: string;
    pickup: GeoPoint;
    dropoff?: GeoPoint;
    vehicleCategory?: string | null;
    weightKg?: number | null;
    volumeM3?: number | null;
    preferredDate?: string | null;
    customerId?: string;
    totalSantim?: number;
    preferredDriverId?: string | null;
  };
  'order.assigned': { orderId: string; driverId: string; tripId?: string | null; vehicleId?: string | null; customerId?: string; orgId?: string | null };
  'order.picked_up': { orderId: string; tripId: string; at: string };
  'order.delivered': { orderId: string; tripId: string; at: string };
  'order.completed': { orderId: string; driverId: string; customerId: string; totalSantim: number };
  'order.cancelled': { orderId: string; reason?: string | null; paid: boolean; refundNeeded: boolean; customerId?: string; driverId?: string | null };
  'order.refund_requested': { orderId: string; paymentId?: string | null; amountSantim?: number | null; reason?: string };
  'pricing.catalog_published': { versionId: string; version: number; publishedBy?: string | null };
  'matching.offer_created': { offerId: string; orderId: string; driverId: string; expiresAt: string; priceSantim?: number; distanceKm?: number };
  'matching.offer_accepted': { offerId: string; orderId: string; driverId: string; vehicleId?: string | null };
  'matching.offer_rejected': { offerId: string; orderId: string; driverId: string; reason?: string | null };
  'matching.offer_exhausted': { orderId: string; attempts: number };
  'trip.started': { tripId: string; orderId: string; driverId: string };
  'trip.picked_up': { tripId: string; orderId: string; photoIds: string[]; driverId?: string; at?: string };
  'trip.delivered': { tripId: string; orderId: string; driverId: string; proofIds: string[]; at?: string };
  'trip.cancelled': { tripId: string; reason?: string | null; orderId?: string; driverId?: string; cancelledBy?: string };
  'trip.failed': { tripId: string; reason?: string | null; orderId?: string; driverId?: string };
  'review.created': { reviewId: string; tripId: string; driverId: string; rating: number; reviewerId?: string; reviewedUserId?: string };
  'rating.updated': { reviewId?: string; tripId?: string; driverId: string; rating: number; ratingCount?: number; userId?: string };
  'payment.initiated': { paymentId: string; orderId: string; amountSantim: number; txRef: string };
  'payment.succeeded': { paymentId: string; orderId: string; amountSantim: number; txRef: string; currency?: string; customerId?: string };
  'payment.failed': { paymentId: string; orderId: string; reason?: string | null };
  'payment.refunded': { paymentId: string; refundId: string; amountSantim: number; orderId?: string };
  'wallet.credited': { walletId: string; userId: string; amountSantim: number; ref: string; reason?: string };
  'withdrawal.requested': { withdrawalId: string; userId: string; amountSantim: number };
  'withdrawal.approved': { withdrawalId: string; userId: string; amountSantim: number };
  'withdrawal.paid': { withdrawalId: string; userId: string; amountSantim: number; reference?: string | null };
  'withdrawal.rejected': { withdrawalId: string; userId: string; amountSantim: number; reason?: string | null };
  'notification.sent': { messageId: string; userId: string; channel: string; templateKey: string };
  'notification.failed': { messageId: string; userId: string; channel: string; templateKey: string; error?: string };
  'admin.dispute_opened': { disputeId: string; orderId: string; openedBy: string; tripId?: string | null };
  'admin.dispute_resolved': {
    disputeId: string;
    orderId: string;
    decision: 'REFUND_CUSTOMER' | 'PAY_DRIVER' | 'PARTIAL' | 'CLOSE';
    refundSantim: number;
    driverAdjustmentSantim?: number;
    tripId?: string | null;
    resolvedBy?: string;
  };
  'admin.action_performed': { actorId: string; action: string; entityType?: string | null; entityId?: string | null };
  'admin.settings_changed': { actorId: string; keys: string[] };
}
