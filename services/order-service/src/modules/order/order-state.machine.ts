import { ApiError, OrderStatus } from '@yc/contracts';
import type { EventType } from '@yc/events';

/**
 * Order status machine (design Section 7.2, diagram docs/microservices/diagrams/06-order-lifecycle.mmd).
 * Order and Pricing is the only writer of the order status. Every transition has a rule:
 * who may trigger it, from which state, and what event it produces.
 *
 * Edges marked (diagram) are drawn in the design diagram. Edges marked (rule) come from the
 * written rules in design 5.7 (cancel rules), 5.12 (dispute states) and 6.5 (saga
 * compensations) that the diagram leaves implicit.
 */
export type OrderActor = 'CUSTOMER' | 'DRIVER' | 'ADMIN' | 'SYSTEM';

export interface Transition {
  from: OrderStatus;
  to: OrderStatus;
  actors: OrderActor[];
  trigger: string;
  /** Events published when this transition happens (via the outbox, same transaction). */
  events: EventType[];
  source: 'diagram' | 'rule';
}

const S = OrderStatus;

export const TRANSITIONS: readonly Transition[] = [
  // creation and quote
  { from: S.DRAFT, to: S.QUOTED, actors: ['CUSTOMER', 'SYSTEM'], trigger: 'pricing quote created', events: ['order.created'], source: 'diagram' },
  { from: S.DRAFT, to: S.CANCELLED, actors: ['CUSTOMER', 'ADMIN', 'SYSTEM'], trigger: 'cancel or draft expired (24 h)', events: ['order.cancelled'], source: 'rule' },
  { from: S.QUOTED, to: S.CANCELLED, actors: ['CUSTOMER', 'ADMIN', 'SYSTEM'], trigger: 'cancel or quote expired (24 h)', events: ['order.cancelled'], source: 'rule' },
  // payment
  { from: S.QUOTED, to: S.AWAITING_PAYMENT, actors: ['CUSTOMER'], trigger: 'customer clicks checkout', events: [], source: 'diagram' },
  { from: S.AWAITING_PAYMENT, to: S.SEARCHING, actors: ['SYSTEM'], trigger: 'payment.succeeded', events: ['order.matching_requested'], source: 'diagram' },
  { from: S.AWAITING_PAYMENT, to: S.CANCELLED, actors: ['CUSTOMER', 'ADMIN', 'SYSTEM'], trigger: 'customer cancels or payment timeout (30 min)', events: ['order.cancelled'], source: 'diagram' },
  // matching
  { from: S.SEARCHING, to: S.SEARCHING, actors: ['SYSTEM'], trigger: 'offer expired or rejected, next batch (handled inside Matching)', events: [], source: 'diagram' },
  { from: S.SEARCHING, to: S.ASSIGNED, actors: ['SYSTEM'], trigger: 'matching.offer_accepted', events: ['order.assigned'], source: 'diagram' },
  { from: S.SEARCHING, to: S.NO_DRIVER, actors: ['SYSTEM'], trigger: 'matching.offer_exhausted', events: [], source: 'diagram' },
  { from: S.SEARCHING, to: S.REFUND_PENDING, actors: ['CUSTOMER', 'ADMIN'], trigger: 'cancel after payment, before assignment (refund)', events: ['order.cancelled', 'order.refund_requested'], source: 'rule' },
  { from: S.NO_DRIVER, to: S.SEARCHING, actors: ['CUSTOMER', 'ADMIN', 'SYSTEM'], trigger: 'customer retries search (or scheduled T-30 min fallback)', events: ['order.matching_requested'], source: 'diagram' },
  { from: S.NO_DRIVER, to: S.REFUND_PENDING, actors: ['CUSTOMER', 'ADMIN'], trigger: 'customer cancels', events: ['order.cancelled', 'order.refund_requested'], source: 'diagram' },
  // assignment
  { from: S.ASSIGNED, to: S.SEARCHING, actors: ['SYSTEM'], trigger: 'driver cancels / trip failed before pickup (re-match, no extra charge)', events: ['order.matching_requested'], source: 'diagram' },
  { from: S.ASSIGNED, to: S.PICKED_UP, actors: ['SYSTEM'], trigger: 'trip.picked_up (pickup proof and customer confirm)', events: ['order.picked_up'], source: 'diagram' },
  { from: S.ASSIGNED, to: S.DISPUTED, actors: ['SYSTEM'], trigger: 'admin.dispute_opened before pickup', events: [], source: 'diagram' },
  { from: S.ASSIGNED, to: S.REFUND_PENDING, actors: ['CUSTOMER', 'ADMIN'], trigger: 'cancel after assignment (reason required, refund)', events: ['order.cancelled', 'order.refund_requested'], source: 'rule' },
  // trip
  { from: S.PICKED_UP, to: S.IN_TRANSIT, actors: ['SYSTEM'], trigger: 'truck moves', events: [], source: 'diagram' },
  { from: S.PICKED_UP, to: S.DISPUTED, actors: ['SYSTEM'], trigger: 'admin.dispute_opened (5.12: PICKED_UP allowed)', events: [], source: 'rule' },
  { from: S.PICKED_UP, to: S.DELIVERED, actors: ['SYSTEM'], trigger: 'trip.delivered arrives before the in-transit step', events: ['order.delivered'], source: 'rule' },
  { from: S.IN_TRANSIT, to: S.DELIVERED, actors: ['SYSTEM'], trigger: 'trip.delivered (delivery proof and customer confirm)', events: ['order.delivered'], source: 'diagram' },
  { from: S.IN_TRANSIT, to: S.DISPUTED, actors: ['SYSTEM'], trigger: 'damage, delay, or lost cargo (admin.dispute_opened / trip.failed)', events: [], source: 'diagram' },
  { from: S.DELIVERED, to: S.DISPUTED, actors: ['SYSTEM'], trigger: 'admin.dispute_opened within 48 hours', events: [], source: 'diagram' },
  { from: S.DELIVERED, to: S.COMPLETED, actors: ['SYSTEM'], trigger: 'dispute window passed; wallet credited and receipt sent', events: ['order.completed'], source: 'diagram' },
  // disputes
  { from: S.DISPUTED, to: S.COMPLETED, actors: ['SYSTEM'], trigger: 'admin.dispute_resolved for driver (PAY_DRIVER, CLOSE)', events: ['order.completed'], source: 'diagram' },
  { from: S.DISPUTED, to: S.REFUND_PENDING, actors: ['SYSTEM'], trigger: 'admin.dispute_resolved for customer (REFUND_CUSTOMER, PARTIAL)', events: ['order.refund_requested'], source: 'diagram' },
  // refunds
  { from: S.REFUND_PENDING, to: S.REFUNDED, actors: ['SYSTEM'], trigger: 'payment.refunded', events: [], source: 'diagram' },
];

export const TERMINAL_STATUSES: readonly OrderStatus[] = [S.COMPLETED, S.REFUNDED, S.CANCELLED];

export function findTransition(from: string, to: string): Transition | undefined {
  return TRANSITIONS.find((t) => t.from === from && t.to === to);
}

export function canTransition(from: string, to: string, actor: OrderActor): boolean {
  const t = findTransition(from, to);
  return !!t && t.actors.includes(actor);
}

/** Throws 409 INVALID_ORDER_STATE when the move is not in the table, 403 when the actor may not make it. */
export function assertTransition(from: string, to: string, actor: OrderActor): Transition {
  const t = findTransition(from, to);
  if (!t) {
    throw ApiError.conflict(`Order cannot move from ${from} to ${to}`, 'INVALID_ORDER_STATE', { from, to });
  }
  if (!t.actors.includes(actor)) {
    throw ApiError.forbidden(`${actor} may not move an order from ${from} to ${to}`, 'TRANSITION_NOT_ALLOWED');
  }
  return t;
}

export const nextStatuses = (from: string): OrderStatus[] => TRANSITIONS.filter((t) => t.from === from).map((t) => t.to);

/** Statuses a customer cancel may start from, and the target status (design 5.7 cancel rules). */
export type CancelDecision =
  | { kind: 'cancel'; to: typeof S.CANCELLED; refundNeeded: false }
  | { kind: 'refund'; to: typeof S.REFUND_PENDING; refundNeeded: true; reasonRequired: boolean }
  | { kind: 'use_dispute' }
  | { kind: 'invalid' };

export function decideCancel(status: string): CancelDecision {
  switch (status) {
    case S.DRAFT:
    case S.QUOTED:
    case S.AWAITING_PAYMENT:
      return { kind: 'cancel', to: S.CANCELLED, refundNeeded: false };
    case S.SEARCHING:
    case S.NO_DRIVER:
      return { kind: 'refund', to: S.REFUND_PENDING, refundNeeded: true, reasonRequired: false };
    case S.ASSIGNED:
      return { kind: 'refund', to: S.REFUND_PENDING, refundNeeded: true, reasonRequired: true };
    case S.PICKED_UP:
    case S.IN_TRANSIT:
    case S.DELIVERED:
    case S.DISPUTED:
      return { kind: 'use_dispute' };
    default:
      return { kind: 'invalid' };
  }
}

/** Old app filter `status=active`. */
export const ACTIVE_STATUSES: OrderStatus[] = [S.AWAITING_PAYMENT, S.SEARCHING, S.NO_DRIVER, S.ASSIGNED, S.PICKED_UP, S.IN_TRANSIT, S.DISPUTED];
/** Old /shipments/active-count counted driver_assigned + in_transit. */
export const IN_PROGRESS_STATUSES: OrderStatus[] = [S.ASSIGNED, S.PICKED_UP, S.IN_TRANSIT];
