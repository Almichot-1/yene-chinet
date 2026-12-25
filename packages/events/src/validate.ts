import type { EventType } from './catalog';
import { EVENT_SCHEMAS, FieldSchema } from './schemas.generated';

/**
 * Validates an event payload against the generated contract (asyncapi.yaml / schemas.generated.ts).
 * Returns a list of problems; empty means valid. Extra fields are allowed (schemas are open).
 */
export function validateEventPayload(eventType: EventType | string, payload: unknown): string[] {
  const schema = (EVENT_SCHEMAS as Record<string, { required: string[]; properties: Record<string, FieldSchema> }>)[eventType];
  if (!schema) return [`unknown event type ${eventType}`];
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return ['payload must be an object'];
  const p = payload as Record<string, unknown>;
  const errors: string[] = [];
  for (const key of schema.required) {
    if (p[key] === undefined) errors.push(`${key} is required`);
  }
  for (const [key, fs] of Object.entries(schema.properties)) {
    const v = p[key];
    if (v === undefined) continue;
    const e = checkField(fs, v, key);
    if (e) errors.push(e);
  }
  return errors;
}

function checkField(fs: FieldSchema, v: unknown, path: string): string | null {
  if (v === null) return fs.nullable ? null : `${path} must not be null`;
  switch (fs.type) {
    case 'string':
      if (typeof v !== 'string') return `${path} must be a string`;
      if (fs.enum && !fs.enum.includes(v)) return `${path} must be one of ${fs.enum.join(', ')}`;
      return null;
    case 'number':
      return typeof v === 'number' && Number.isFinite(v) ? null : `${path} must be a number`;
    case 'integer':
      return Number.isSafeInteger(v) ? null : `${path} must be an integer (santim)`;
    case 'boolean':
      return typeof v === 'boolean' ? null : `${path} must be a boolean`;
    case 'array':
      if (!Array.isArray(v)) return `${path} must be an array`;
      for (let i = 0; i < v.length; i += 1) {
        const e = fs.items ? checkField(fs.items, v[i], `${path}[${i}]`) : null;
        if (e) return e;
      }
      return null;
    case 'object': {
      if (typeof v !== 'object' || Array.isArray(v)) return `${path} must be an object`;
      for (const r of fs.required ?? []) if ((v as any)[r] === undefined) return `${path}.${r} is required`;
      for (const [k, sub] of Object.entries(fs.properties ?? {})) {
        const val = (v as any)[k];
        if (val === undefined) continue;
        const e = checkField(sub, val, `${path}.${k}`);
        if (e) return e;
      }
      return null;
    }
    default:
      return null;
  }
}

export class EventContractError extends Error {
  constructor(public readonly eventType: string, public readonly problems: string[]) {
    super(`Event ${eventType} breaks its contract: ${problems.join('; ')}`);
    this.name = 'EventContractError';
  }
}

/**
 * Smallest payload the contract allows (required fields only, placeholder values),
 * merged with overrides. Used by consumer-side contract tests: a consumer must cope
 * with every optional field missing.
 */
export function minimalEventPayload<T extends EventType>(eventType: T, overrides: Record<string, unknown> = {}): any {
  const schema = (EVENT_SCHEMAS as Record<string, { required: string[]; properties: Record<string, FieldSchema> }>)[eventType];
  const out: Record<string, unknown> = {};
  for (const key of schema.required) out[key] = sample(schema.properties[key], key);
  return { ...out, ...overrides };
}

function sample(fs: FieldSchema | undefined, key: string): unknown {
  if (!fs) return null;
  if (fs.enum) return fs.enum[0];
  switch (fs.type) {
    case 'integer': return 0;
    case 'number': return 0;
    case 'boolean': return false;
    case 'array': return [];
    case 'object': return Object.fromEntries((fs.required ?? []).map((k) => [k, sample(fs.properties?.[k], k)]));
    default: return key.endsWith('At') ? new Date().toISOString() : `${key}-sample`;
  }
}
