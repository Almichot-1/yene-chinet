import { ApiError, TripStatus } from '@yc/contracts';

/**
 * Trip lifecycle (design 5.9):
 * ASSIGNED → DRIVER_EN_ROUTE → ARRIVED_PICKUP → PICKED_UP → IN_TRANSIT → ARRIVED_DROPOFF → DELIVERED,
 * plus terminal CANCELLED and FAILED.
 *
 * PICKED_UP → IN_TRANSIT happens only once the pickup is confirmed (customer or 10-min auto-confirm).
 * IN_TRANSIT/ARRIVED_DROPOFF → DELIVERED happens only once delivery is confirmed.
 * CANCELLED is possible only before pickup; after pickup a trip can only FAIL (or become a dispute).
 */
export const TRIP_TRANSITIONS: Record<TripStatus, TripStatus[]> = {
  ASSIGNED: ['DRIVER_EN_ROUTE', 'CANCELLED', 'FAILED'],
  DRIVER_EN_ROUTE: ['ARRIVED_PICKUP', 'CANCELLED', 'FAILED'],
  ARRIVED_PICKUP: ['PICKED_UP', 'CANCELLED', 'FAILED'],
  PICKED_UP: ['IN_TRANSIT', 'FAILED'],
  IN_TRANSIT: ['ARRIVED_DROPOFF', 'DELIVERED', 'FAILED'],
  ARRIVED_DROPOFF: ['DELIVERED', 'FAILED'],
  DELIVERED: [],
  CANCELLED: [],
  FAILED: [],
};

export const TERMINAL_STATUSES: TripStatus[] = ['DELIVERED', 'CANCELLED', 'FAILED'];
export const ACTIVE_STATUSES: TripStatus[] = ['ASSIGNED', 'DRIVER_EN_ROUTE', 'ARRIVED_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'ARRIVED_DROPOFF'];
export const PRE_PICKUP_STATUSES: TripStatus[] = ['ASSIGNED', 'DRIVER_EN_ROUTE', 'ARRIVED_PICKUP'];
export const POST_PICKUP_STATUSES: TripStatus[] = ['PICKED_UP', 'IN_TRANSIT', 'ARRIVED_DROPOFF', 'DELIVERED'];

export const isTerminal = (s: string): boolean => (TERMINAL_STATUSES as string[]).includes(s);
export const isActive = (s: string): boolean => (ACTIVE_STATUSES as string[]).includes(s);
export const isPrePickup = (s: string): boolean => (PRE_PICKUP_STATUSES as string[]).includes(s);

export function canTransition(from: string, to: string): boolean {
  return (TRIP_TRANSITIONS[from as TripStatus] ?? []).includes(to as TripStatus);
}

export function assertTransition(from: string, to: string): void {
  if (!canTransition(from, to)) {
    throw ApiError.unprocessable(`Cannot move trip from ${from} to ${to}`, 'INVALID_TRIP_STATE', { from, to });
  }
}

/** Driver cancel is allowed only before pickup (design 5.7 cancel rules, CONVENTIONS §6.9). */
export const canDriverCancel = (status: string): boolean => isPrePickup(status);

export type ConfirmStage = 'PICKUP' | 'DELIVERY';

/**
 * Whether a customer/auto confirmation is accepted now.
 * PICKUP: driver proof submitted (status PICKED_UP) and not yet confirmed.
 * DELIVERY: delivery proof submitted (deliveryProofAt) and trip not yet DELIVERED.
 */
export function confirmationState(
  trip: { status: string; deliveryProofAt?: Date | null; pickupConfirmedAt?: Date | null; deliveryConfirmedAt?: Date | null },
  stage: ConfirmStage,
): 'ACCEPT' | 'ALREADY_CONFIRMED' | 'PROOF_MISSING' | 'INVALID_STATE' {
  if (stage === 'PICKUP') {
    if (trip.pickupConfirmedAt) return 'ALREADY_CONFIRMED';
    if (trip.status === 'PICKED_UP') return 'ACCEPT';
    if (isPrePickup(trip.status)) return 'PROOF_MISSING';
    return 'INVALID_STATE';
  }
  if (trip.deliveryConfirmedAt || trip.status === 'DELIVERED') return 'ALREADY_CONFIRMED';
  if ((trip.status === 'IN_TRANSIT' || trip.status === 'ARRIVED_DROPOFF') && trip.deliveryProofAt) return 'ACCEPT';
  if (trip.status === 'IN_TRANSIT' || trip.status === 'ARRIVED_DROPOFF' || isPrePickup(trip.status) || trip.status === 'PICKED_UP') {
    return 'PROOF_MISSING';
  }
  return 'INVALID_STATE';
}

/** Old lowercase status filters (driver/admin apps) → design statuses. "active" expands. */
const LEGACY: Record<string, TripStatus[]> = {
  active: ACTIVE_STATUSES,
  scheduled: ['ASSIGNED'],
  assigned: ['ASSIGNED'],
  driver_arriving: ['DRIVER_EN_ROUTE'],
  cargo_picked: ['PICKED_UP'],
  in_transit: ['IN_TRANSIT'],
  arrived_at_dropoff: ['ARRIVED_DROPOFF'],
  delivered: ['DELIVERED'],
  completed: ['DELIVERED'],
  cancelled: ['CANCELLED'],
  failed: ['FAILED'],
};

export function parseStatusFilter(raw?: string | string[]): TripStatus[] {
  if (!raw) return [];
  const parts = (Array.isArray(raw) ? raw : [raw]).flatMap((r) => String(r).split(',')).map((s) => s.trim()).filter(Boolean);
  const out = new Set<TripStatus>();
  for (const p of parts) {
    if ((Object.keys(TRIP_TRANSITIONS) as string[]).includes(p.toUpperCase())) out.add(p.toUpperCase() as TripStatus);
    else for (const s of LEGACY[p.toLowerCase()] ?? []) out.add(s);
  }
  return [...out];
}
