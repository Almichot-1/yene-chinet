import { z } from 'zod';
import { ApiError } from '@yc/contracts';

/**
 * Platform settings (old SystemConfig keys). Pricing values (baseFare, perKmRate)
 * moved to the Order and Pricing catalog and are no longer settings here.
 * Money settings are integer santim.
 */
export const SETTING_SCHEMAS = {
  platformServiceFeePercentage: z.number().min(0).max(100),
  maxMatchingRadiusKm: z.number().min(1).max(200),
  driverCancellationPenaltySantim: z.number().int().min(0).max(100_000_000),
  otpExpiryMinutes: z.number().int().min(1).max(60),
  disputeWindowHours: z.number().int().min(1).max(720),
  unpaidOrderTimeoutMinutes: z.number().int().min(5).max(1440),
} as const;

export type SettingKey = keyof typeof SETTING_SCHEMAS;

export const DEFAULT_SETTINGS: Record<SettingKey, number> = {
  platformServiceFeePercentage: 10,
  maxMatchingRadiusKm: 15,
  driverCancellationPenaltySantim: 5000,
  otpExpiryMinutes: 5,
  disputeWindowHours: 48,
  unpaidOrderTimeoutMinutes: 30,
};

/** Old key names accepted on write (old admin-web), converted to the new key. */
const LEGACY_KEYS: Record<string, { key: SettingKey; convert?: (v: unknown) => unknown }> = {
  driverCancellationPenalty: { key: 'driverCancellationPenaltySantim', convert: (v) => (typeof v === 'number' ? Math.round(v * 100) : v) },
};

/** Read-only legacy keys silently ignored on write (now owned by the pricing catalog). */
const IGNORED_KEYS = new Set(['baseFare', 'perKmRate', 'featureFlags']);

const FLAG_KEY = /^[a-z][a-zA-Z0-9_.-]{1,63}$/;

export interface SettingsUpdate {
  settings: Partial<Record<SettingKey, number>>;
  featureFlags: Record<string, boolean>;
}

/** Validates a PUT/PATCH body. Flat setting keys plus an optional `featureFlags` object. */
export function parseSettingsUpdate(body: unknown): SettingsUpdate {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw ApiError.badRequest('Body must be an object');
  const raw = body as Record<string, unknown>;
  const settings: Partial<Record<SettingKey, number>> = {};
  const errors: Record<string, string[]> = {};

  for (const [k, v] of Object.entries(raw)) {
    if (IGNORED_KEYS.has(k)) continue;
    const legacy = LEGACY_KEYS[k];
    const key = (legacy?.key ?? k) as SettingKey;
    const value = legacy?.convert ? legacy.convert(v) : v;
    const schema = SETTING_SCHEMAS[key];
    if (!schema) {
      errors[k] = ['Unknown setting'];
      continue;
    }
    const r = schema.safeParse(typeof value === 'string' && value.trim() !== '' ? Number(value) : value);
    if (!r.success) errors[k] = r.error.issues.map((i) => i.message);
    else settings[key] = r.data;
  }

  const featureFlags: Record<string, boolean> = {};
  if (raw.featureFlags !== undefined) {
    if (!raw.featureFlags || typeof raw.featureFlags !== 'object' || Array.isArray(raw.featureFlags)) {
      errors.featureFlags = ['featureFlags must be an object of booleans'];
    } else {
      for (const [k, v] of Object.entries(raw.featureFlags as Record<string, unknown>)) {
        if (!FLAG_KEY.test(k)) errors[`featureFlags.${k}`] = ['Invalid flag key'];
        else if (typeof v !== 'boolean') errors[`featureFlags.${k}`] = ['Flag value must be boolean'];
        else featureFlags[k] = v;
      }
    }
  }

  if (Object.keys(errors).length) throw ApiError.badRequest('Invalid settings', { fields: errors });
  if (!Object.keys(settings).length && !Object.keys(featureFlags).length) throw ApiError.badRequest('Nothing to update');
  return { settings, featureFlags };
}
