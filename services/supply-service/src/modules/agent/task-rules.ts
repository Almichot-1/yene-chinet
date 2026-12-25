import { ApiError } from '@yc/contracts';

/**
 * Design 5.5 agent rule: "A task cannot be submitted without: driver identity
 * document, licence, vehicle registration, and insurance."
 */
export const TASK_REQUIRED_DOCS: { label: string; anyOf: string[] }[] = [
  { label: 'driver identity document', anyOf: ['NATIONAL_ID'] },
  { label: 'licence', anyOf: ['DRIVER_LICENSE'] },
  { label: 'vehicle registration', anyOf: ['VEHICLE_REGISTRATION', 'VEHICLE_OWNERSHIP'] },
  { label: 'insurance', anyOf: ['VEHICLE_INSURANCE'] },
];

export function missingTaskDocs(docTypes: string[]): string[] {
  const set = new Set(docTypes);
  return TASK_REQUIRED_DOCS.filter((r) => !r.anyOf.some((t) => set.has(t))).map((r) => r.label);
}

export function assertTaskComplete(docTypes: string[]): void {
  const missing = missingTaskDocs(docTypes);
  if (missing.length) {
    throw ApiError.unprocessable(`Task cannot be submitted without: ${missing.join(', ')}`, 'TASK_DOCUMENTS_MISSING', { missing });
  }
}

/** Task states: ASSIGNED -> ACCEPTED -> VISITED -> SUBMITTED -> APPROVED | REJECTED (+ CANCELLED). */
export const TASK_TRANSITIONS: Record<string, string[]> = {
  ASSIGNED: ['ACCEPTED', 'CANCELLED'],
  ACCEPTED: ['VISITED', 'SUBMITTED', 'CANCELLED'],
  VISITED: ['VISITED', 'SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['APPROVED', 'REJECTED', 'SUBMITTED'],
  REJECTED: ['SUBMITTED'],
  APPROVED: [],
  CANCELLED: [],
};

export function assertTaskTransition(from: string, to: string): void {
  if (!(TASK_TRANSITIONS[from] ?? []).includes(to)) {
    throw ApiError.conflict(`Task cannot move from ${from} to ${to}`, 'INVALID_TASK_STATE', { from, to });
  }
}
