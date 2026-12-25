import { ApiError } from '@yc/contracts';

/** Ported from the old backend utils/auth.helper.ts. */
export const ETHIOPIAN_PHONE_REGEX = /^(?:\+251|251|0)?9\d{8}$/;

export function normalizeEthiopianPhone(raw: string): string {
  const normalized = String(raw ?? '').replace(/[\s-]/g, '');
  if (!ETHIOPIAN_PHONE_REGEX.test(normalized)) {
    throw ApiError.badRequest('Invalid Ethiopian phone number. Use +2519XXXXXXXX or 09XXXXXXXX.', undefined, 'INVALID_PHONE');
  }
  if (normalized.startsWith('+251')) return normalized;
  if (normalized.startsWith('251')) return `+${normalized}`;
  if (normalized.startsWith('09')) return `+251${normalized.slice(1)}`;
  if (normalized.startsWith('9')) return `+251${normalized}`;
  return normalized;
}

export const sanitizeEmail = (email?: string | null): string | undefined => {
  if (!email) return undefined;
  const trimmed = email.trim().toLowerCase();
  return trimmed.length ? trimmed : undefined;
};

/** Old app rule: the password is a 4-digit PIN (kept: old code wins on business logic). */
export function assertPin(password: string): void {
  if (!password || !/^\d{4}$/.test(password)) {
    throw ApiError.badRequest('PIN must be exactly 4 digits', undefined, 'WEAK_PASSWORD');
  }
}

/** Staff accounts (ADMIN, SUPER_ADMIN) use a real password: at least 8 characters. */
export function assertStaffPassword(password: string): void {
  if (!password || password.length < 8) {
    throw ApiError.badRequest('Password must be at least 8 characters', undefined, 'WEAK_PASSWORD');
  }
}
