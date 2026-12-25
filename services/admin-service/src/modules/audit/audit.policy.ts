import { Roles } from '@yc/contracts';

/**
 * Visibility rule (design 5.12): "Only a Super Admin sees all rows."
 * Rows marked sensitive are hidden from ADMIN. Sensitive = settings/feature
 * flags, exports (bulk personal data), ledger and money movements, role changes.
 */
export const SENSITIVE_ACTIONS = new Set<string>([
  'SETTINGS_UPDATED',
  'FEATURE_FLAGS_UPDATED',
  'EXPORT_CREATED',
  'EXPORT_DOWNLOADED',
  'LEDGER_ADJUSTMENT',
  'DISPUTE_ESCALATED',
  'identity.roles_changed',
  'admin.settings_changed',
]);

const SENSITIVE_EVENT_PREFIXES = ['payment.', 'wallet.', 'withdrawal.'];

export function isSensitiveAction(action: string): boolean {
  if (SENSITIVE_ACTIONS.has(action)) return true;
  if (action.startsWith('LEDGER_')) return true;
  return SENSITIVE_EVENT_PREFIXES.some((p) => action.startsWith(p));
}

/** Prisma `where` fragment for a viewer. SUPER_ADMIN: everything; ADMIN: non-sensitive rows only. */
export function visibilityFilter(role: string): Record<string, unknown> {
  return role === Roles.SUPER_ADMIN ? {} : { sensitive: false };
}

/** Summaries stored in before/after are trimmed so one row never carries a whole document. */
export function summarize(value: unknown, maxChars = 4000): unknown {
  if (value === undefined || value === null) return null;
  const json = JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
  if (json.length <= maxChars) return JSON.parse(json);
  return { truncated: true, preview: json.slice(0, maxChars) };
}

/** Picks the actor of a domain event from common payload fields. */
export function actorFromPayload(payload: Record<string, unknown> | undefined): string | null {
  if (!payload) return null;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  for (const k of ['actorId', 'decidedBy', 'resolvedBy', 'openedBy', 'verifiedBy', 'publishedBy']) {
    const v = payload[k];
    if (typeof v === 'string' && uuid.test(v)) return v;
  }
  return null;
}
