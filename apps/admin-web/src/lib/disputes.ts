import type { DisputeItem } from '../types/admin';

export const DISPUTE_REASON_KEYS = ['payment', 'service', 'damage', 'other'] as const;
export type DisputeReasonKey = (typeof DISPUTE_REASON_KEYS)[number];

const REASON_LABELS: Record<DisputeReasonKey, string> = {
  payment: 'Payment Issue',
  service: 'Service Quality',
  damage: 'Damaged Cargo',
  other: 'Other',
};

export const isDisputeReasonKey = (value: unknown): value is DisputeReasonKey =>
  typeof value === 'string' && (DISPUTE_REASON_KEYS as readonly string[]).includes(value);

/**
 * Disputes filed before the category split packed the whole claim into `reason`
 * (e.g. "Payment: goods crushed"). Anything that is not a known key is shown
 * verbatim so legacy evidence is never hidden.
 */
export function disputeReasonLabel(reason?: string | null): string {
  const trimmed = reason?.trim();
  if (!trimmed) return 'Unspecified';
  if (isDisputeReasonKey(trimmed.toLowerCase())) return REASON_LABELS[trimmed.toLowerCase() as DisputeReasonKey];
  return trimmed;
}

export type ComplainantRole = 'driver' | 'customer' | 'unknown';

/**
 * Pre-attribution disputes carry no `openedByRole`, so the complainant cannot be
 * recovered. They render as 'unknown' rather than defaulting to the customer,
 * which previously mislabelled every legacy row.
 */
export function complainantRole(dispute: Pick<DisputeItem, 'openedByRole' | 'openedById' | 'driverId'>): ComplainantRole {
  const role = dispute.openedByRole?.trim().toLowerCase();
  if (role === 'driver' || role === 'customer') return role;
  // Defensive: an openedById that matches the trip driver is a reliable signal
  // even if the role was never persisted.
  if (dispute.openedById && dispute.driverId && dispute.openedById === dispute.driverId) return 'driver';
  return 'unknown';
}

export const COMPLAINANT_LABELS: Record<ComplainantRole, string> = {
  driver: 'Driver',
  customer: 'Customer',
  unknown: 'Unknown',
};

/** Best available display name for the party that opened the dispute. */
export function complainantName(
  dispute: DisputeItem,
  role: ComplainantRole = complainantRole(dispute),
): string {
  if (role === 'driver') return dispute.driver?.fullName || dispute.openedBy?.fullName || 'Driver';
  if (role === 'customer') return dispute.customer?.fullName || dispute.openedBy?.fullName || 'Customer';
  return dispute.openedBy?.fullName || 'Unknown';
}

export function complainantPhone(dispute: DisputeItem, role: ComplainantRole = complainantRole(dispute)): string {
  if (role === 'driver') return dispute.driver?.phone || dispute.openedBy?.phone || '';
  if (role === 'customer') return dispute.customer?.phone || dispute.openedBy?.phone || '';
  return dispute.openedBy?.phone || '';
}

export const COMPLAINANT_FILTERS: { value: string; label: string }[] = [
  { value: 'all', label: 'All Complainants' },
  { value: 'driver', label: 'Opened by Driver' },
  { value: 'customer', label: 'Opened by Customer' },
];

/**
 * Whether the platform — not the other trip party — owes the complainant.
 *
 * A driver's fare is credited from the platform-held balance, so on a
 * driver-filed payment claim it is the platform that owes the money and the
 * customer is simply the other party on the trip. Labelling the customer the
 * respondent sends the admin after someone with nothing to do with the debt.
 *
 * Deliberately narrow: only an exact `payment` category filed by the driver.
 * Legacy packed reasons (e.g. "Payment: goods crushed") are left to render
 * verbatim as the category rather than being guessed at, because
 * over-attributing the debtor is worse than omitting the hint.
 */
export function isPlatformResponsible(
  dispute: Pick<DisputeItem, 'openedByRole' | 'openedById' | 'driverId' | 'reason'>,
): boolean {
  if (complainantRole(dispute) !== 'driver') return false;
  return dispute.reason?.trim().toLowerCase() === 'payment';
}

/**
 * The trip parties an admin may need to contact about a dispute.
 *
 * Both are returned rather than a single "respondent" because a dispute is not
 * a binary contest: the admin may need to reach either party, and naming one of
 * them *the* respondent asserts a liability the data does not support.
 */
export function tripParticipants(
  dispute: DisputeItem,
): { label: string; name: string; phone: string }[] {
  const parties = [
    { label: 'Driver', user: dispute.driver },
    { label: 'Customer', user: dispute.customer },
  ];

  return parties
    .filter((party): party is typeof party & { user: NonNullable<typeof party.user> } => !!party.user)
    .map((party) => ({
      label: party.label,
      name: party.user.fullName || party.label,
      phone: party.user.phone || '—',
    }));
}