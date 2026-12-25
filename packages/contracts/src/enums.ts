/**
 * Shared status and role values. These are the design values (UPPER_CASE)
 * and are used in APIs, events and databases.
 */

/** Design Sections 5.3 and 9.1. */
export const Roles = {
  CUSTOMER: 'CUSTOMER',
  DRIVER: 'DRIVER',
  AGENT: 'AGENT',
  FLEET_OWNER: 'FLEET_OWNER',
  ADMIN: 'ADMIN',
  SUPER_ADMIN: 'SUPER_ADMIN',
} as const;
export type Role = (typeof Roles)[keyof typeof Roles];
export const ALL_ROLES: Role[] = Object.values(Roles);
export const ADMIN_ROLES: Role[] = [Roles.ADMIN, Roles.SUPER_ADMIN];

/** Old role strings -> design roles (old `company` customers become CUSTOMER with a company profile). */
export const LEGACY_ROLE_MAP: Record<string, Role> = {
  customer: Roles.CUSTOMER,
  company: Roles.CUSTOMER,
  driver: Roles.DRIVER,
  fleet_owner: Roles.FLEET_OWNER,
  admin: Roles.ADMIN,
  agent: Roles.AGENT,
  super_admin: Roles.SUPER_ADMIN,
};

/** Account status (Identity). */
export const AccountStatus = {
  PENDING: 'PENDING',
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
  REJECTED: 'REJECTED',
} as const;
export type AccountStatus = (typeof AccountStatus)[keyof typeof AccountStatus];

/** Order status machine (design Section 7.2). */
export const OrderStatus = {
  DRAFT: 'DRAFT',
  QUOTED: 'QUOTED',
  AWAITING_PAYMENT: 'AWAITING_PAYMENT',
  SEARCHING: 'SEARCHING',
  NO_DRIVER: 'NO_DRIVER',
  ASSIGNED: 'ASSIGNED',
  PICKED_UP: 'PICKED_UP',
  IN_TRANSIT: 'IN_TRANSIT',
  DELIVERED: 'DELIVERED',
  COMPLETED: 'COMPLETED',
  DISPUTED: 'DISPUTED',
  REFUND_PENDING: 'REFUND_PENDING',
  REFUNDED: 'REFUNDED',
  CANCELLED: 'CANCELLED',
} as const;
export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];

/** Old FreightRequestStatus -> design OrderStatus (for data migration notes). */
export const LEGACY_ORDER_STATUS_MAP: Record<string, OrderStatus> = {
  pending: OrderStatus.QUOTED,
  scheduled: OrderStatus.QUOTED,
  matching: OrderStatus.SEARCHING,
  matching_failed: OrderStatus.NO_DRIVER,
  driver_assigned: OrderStatus.ASSIGNED,
  in_transit: OrderStatus.IN_TRANSIT,
  delivered: OrderStatus.DELIVERED,
  cancelled: OrderStatus.CANCELLED,
};

/** Trip lifecycle (design Section 5.9). */
export const TripStatus = {
  ASSIGNED: 'ASSIGNED',
  DRIVER_EN_ROUTE: 'DRIVER_EN_ROUTE',
  ARRIVED_PICKUP: 'ARRIVED_PICKUP',
  PICKED_UP: 'PICKED_UP',
  IN_TRANSIT: 'IN_TRANSIT',
  ARRIVED_DROPOFF: 'ARRIVED_DROPOFF',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
  FAILED: 'FAILED',
} as const;
export type TripStatus = (typeof TripStatus)[keyof typeof TripStatus];

export const LEGACY_TRIP_STATUS_MAP: Record<string, TripStatus> = {
  scheduled: TripStatus.ASSIGNED,
  assigned: TripStatus.ASSIGNED,
  driver_arriving: TripStatus.DRIVER_EN_ROUTE,
  cargo_picked: TripStatus.PICKED_UP,
  in_transit: TripStatus.IN_TRANSIT,
  arrived_at_dropoff: TripStatus.ARRIVED_DROPOFF,
  delivered: TripStatus.DELIVERED,
  cancelled: TripStatus.CANCELLED,
};

/** Matching offers (design Section 5.8). */
export const OfferStatus = {
  PENDING: 'PENDING',
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
} as const;
export type OfferStatus = (typeof OfferStatus)[keyof typeof OfferStatus];

export const PaymentStatus = {
  PENDING: 'PENDING',
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
  REFUND_PENDING: 'REFUND_PENDING',
  PARTIALLY_REFUNDED: 'PARTIALLY_REFUNDED',
  REFUNDED: 'REFUNDED',
} as const;
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

export const WithdrawalStatus = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  PAID: 'PAID',
  REJECTED: 'REJECTED',
} as const;
export type WithdrawalStatus = (typeof WithdrawalStatus)[keyof typeof WithdrawalStatus];

/** KYC (design Section 5.5, module kyc). */
export const KycCaseStatus = {
  SUBMITTED: 'SUBMITTED',
  UNDER_REVIEW: 'UNDER_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  INFO_REQUESTED: 'INFO_REQUESTED',
} as const;
export type KycCaseStatus = (typeof KycCaseStatus)[keyof typeof KycCaseStatus];

export const KycCaseType = {
  DRIVER_IDENTITY: 'DRIVER_IDENTITY',
  DRIVER_LICENSE: 'DRIVER_LICENSE',
  VEHICLE_REGISTRATION: 'VEHICLE_REGISTRATION',
  VEHICLE_INSURANCE: 'VEHICLE_INSURANCE',
  AGENT_IDENTITY: 'AGENT_IDENTITY',
  FLEET_ORG: 'FLEET_ORG',
} as const;
export type KycCaseType = (typeof KycCaseType)[keyof typeof KycCaseType];

export const DisputeStatus = {
  OPEN: 'OPEN',
  ASSIGNED: 'ASSIGNED',
  ESCALATED: 'ESCALATED',
  RESOLVED: 'RESOLVED',
  CLOSED: 'CLOSED',
} as const;
export type DisputeStatus = (typeof DisputeStatus)[keyof typeof DisputeStatus];

export const DisputeDecision = {
  REFUND_CUSTOMER: 'REFUND_CUSTOMER',
  PAY_DRIVER: 'PAY_DRIVER',
  PARTIAL: 'PARTIAL',
  CLOSE: 'CLOSE',
} as const;
export type DisputeDecision = (typeof DisputeDecision)[keyof typeof DisputeDecision];

/** Vehicle categories used by the old apps and pricing catalog. */
export const VehicleCategoryCode = {
  PICKUP: 'PICKUP',
  MINI_TRUCK: 'MINI_TRUCK',
  MEDIUM_TRUCK: 'MEDIUM_TRUCK',
  HEAVY_TRUCK: 'HEAVY_TRUCK',
} as const;

export const Languages = ['en', 'am', 'om', 'ti'] as const;
export type Language = (typeof Languages)[number];
