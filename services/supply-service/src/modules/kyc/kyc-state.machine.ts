import { ApiError, KycCaseStatus, KycCaseType } from '@yc/contracts';

/**
 * KYC case states (design 5.5): SUBMITTED -> UNDER_REVIEW -> APPROVED | REJECTED | INFO_REQUESTED.
 * INFO_REQUESTED goes back to SUBMITTED when the owner sends the new document.
 * APPROVED and REJECTED are final: decisions are never overwritten (a rejected
 * owner opens a new case that points to the old one with `resubmissionOf`).
 */
export const KYC_TRANSITIONS: Record<KycCaseStatus, KycCaseStatus[]> = {
  SUBMITTED: ['UNDER_REVIEW'],
  UNDER_REVIEW: ['APPROVED', 'REJECTED', 'INFO_REQUESTED'],
  INFO_REQUESTED: ['SUBMITTED'],
  APPROVED: [],
  REJECTED: [],
};

export const FINAL_KYC_STATUSES: KycCaseStatus[] = ['APPROVED', 'REJECTED'];
export const OPEN_KYC_STATUSES: KycCaseStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED'];

export function canTransition(from: string, to: string): boolean {
  return (KYC_TRANSITIONS[from as KycCaseStatus] ?? []).includes(to as KycCaseStatus);
}

export function assertTransition(from: string, to: string): void {
  if (!canTransition(from, to)) {
    throw ApiError.conflict(`KYC case cannot move from ${from} to ${to}`, 'INVALID_KYC_STATE', { from, to });
  }
}

/**
 * Path a decision takes from the current status. A decision on a SUBMITTED case
 * first records the UNDER_REVIEW step so the history always follows the machine.
 */
export function decisionPath(from: string, decision: 'APPROVED' | 'REJECTED' | 'INFO_REQUESTED'): KycCaseStatus[] {
  if (from === 'SUBMITTED') return ['UNDER_REVIEW', decision];
  assertTransition(from, decision);
  return [decision];
}

export type OwnerType = 'DRIVER' | 'AGENT' | 'FLEET_ORG';

export const CASE_OWNER: Record<KycCaseType, OwnerType> = {
  DRIVER_IDENTITY: 'DRIVER',
  DRIVER_LICENSE: 'DRIVER',
  VEHICLE_REGISTRATION: 'DRIVER',
  VEHICLE_INSURANCE: 'DRIVER',
  AGENT_IDENTITY: 'AGENT',
  FLEET_ORG: 'FLEET_ORG',
};

/** Document types a case of each type must contain (at least one of each group). */
export const CASE_REQUIRED_DOCS: Record<KycCaseType, string[][]> = {
  DRIVER_IDENTITY: [['NATIONAL_ID']],
  DRIVER_LICENSE: [['DRIVER_LICENSE']],
  VEHICLE_REGISTRATION: [['VEHICLE_REGISTRATION', 'VEHICLE_OWNERSHIP', 'VEHICLE_INSPECTION']],
  VEHICLE_INSURANCE: [['VEHICLE_INSURANCE']],
  AGENT_IDENTITY: [['NATIONAL_ID']],
  FLEET_ORG: [],
};

export const VEHICLE_CASE_TYPES: KycCaseType[] = ['VEHICLE_REGISTRATION', 'VEHICLE_INSURANCE'];

export function missingDocsForCase(type: KycCaseType, docTypes: string[]): string[] {
  const set = new Set(docTypes);
  return CASE_REQUIRED_DOCS[type].filter((group) => !group.some((t) => set.has(t))).map((group) => group.join('|'));
}

/** Overall driver KYC status from its open/decided driver cases. */
export function overallDriverKyc(cases: { type: string; status: string; createdAt: Date }[]): string {
  const driverTypes = ['DRIVER_IDENTITY', 'DRIVER_LICENSE'];
  const latest = new Map<string, { status: string; createdAt: Date }>();
  for (const c of cases.filter((x) => driverTypes.includes(x.type) || VEHICLE_CASE_TYPES.includes(x.type as KycCaseType))) {
    const prev = latest.get(c.type);
    if (!prev || prev.createdAt < c.createdAt) latest.set(c.type, c);
  }
  if (!latest.size) return 'NOT_SUBMITTED';
  const statuses = [...latest.values()].map((c) => c.status);
  if (statuses.includes('REJECTED')) return 'REJECTED';
  if (statuses.includes('INFO_REQUESTED')) return 'INFO_REQUESTED';
  const identityDone = driverTypes.every((t) => latest.get(t)?.status === 'APPROVED');
  if (identityDone && statuses.every((s) => s === 'APPROVED')) return 'APPROVED';
  if (statuses.includes('UNDER_REVIEW')) return 'UNDER_REVIEW';
  return 'SUBMITTED';
}
