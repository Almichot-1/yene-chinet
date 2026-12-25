import type { ServiceName } from '@yc/config';

/**
 * Gateway route table (design Section 8.2). Paths are matched after the
 * public prefix `/api/v1` is removed; the remainder is forwarded unchanged
 * (e.g. `/api/v1/orders/123` -> order-service `/orders/123`).
 *
 * Admin paths go to the OWNING service (design 8.2: "/api/v1/admin/kyc/*
 * goes to Supply, /api/v1/admin/withdrawals/* goes to Payment and Wallet").
 * Rules are checked top to bottom; the first match wins.
 */
export interface RouteRule {
  /** Regex on the path without the /api/v1 prefix. */
  pattern: RegExp;
  service: ServiceName;
  /** Optional method filter. */
  methods?: string[];
  description: string;
}

export const ROUTES: RouteRule[] = [
  // ---- admin sub-paths owned by business services --------------------------------
  { pattern: /^\/admin\/users\/[^/]+\/(suspend|roles|status)\/?$/, service: 'identity-service', description: 'Identity admin actions' },
  { pattern: /^\/admin\/customers(\/|$)/, service: 'customer-service', description: 'Customer admin' },
  { pattern: /^\/admin\/(drivers|agents|kyc|vehicles|documents)(\/|$)/, service: 'supply-service', description: 'Supply admin (drivers, agents, KYC)' },
  { pattern: /^\/admin\/orgs(\/|$)/, service: 'fleet-service', description: 'Fleet admin' },
  { pattern: /^\/admin\/(orders|pricing)(\/|$)/, service: 'order-service', description: 'Order and Pricing admin' },
  { pattern: /^\/admin\/matching(\/|$)/, service: 'matching-service', description: 'Matching admin' },
  { pattern: /^\/admin\/(trips|reviews)(\/|$)/, service: 'trip-service', description: 'Trip admin and review moderation' },
  { pattern: /^\/admin\/(payments|wallets|withdrawals|ledger|transactions)(\/|$)/, service: 'payment-service', description: 'Payment and Wallet admin' },
  { pattern: /^\/admin\/notifications(\/|$)/, service: 'notification-service', description: 'Notification admin' },
  { pattern: /^\/admin(\/|$)/, service: 'admin-service', description: 'Admin and Trust (dashboard, users, audit, disputes, exports, settings)' },
  // ---- fleet views served by Order and Trip (design 5.7, 5.9) -------------------
  { pattern: /^\/fleet\/orgs\/[^/]+\/orders(\/|$)/, service: 'order-service', description: 'Org orders' },
  { pattern: /^\/fleet\/orgs\/[^/]+\/trips(\/|$)/, service: 'trip-service', description: 'Org trips' },
  // ---- business prefixes ---------------------------------------------------------
  { pattern: /^\/auth(\/|$)/, service: 'identity-service', description: 'Auth' },
  { pattern: /^\/users(\/|$)/, service: 'identity-service', description: 'Users (design 5.3 GET /users/me; not in the 8.2 table — documented gap)' },
  { pattern: /^\/customers(\/|$)/, service: 'customer-service', description: 'Customer profiles' },
  { pattern: /^\/(drivers|agents|kyc)(\/|$)/, service: 'supply-service', description: 'Supply' },
  { pattern: /^\/fleet(\/|$)/, service: 'fleet-service', description: 'Fleet' },
  { pattern: /^\/(orders|quotes)(\/|$)/, service: 'order-service', description: 'Orders and quotes' },
  { pattern: /^\/pricing(\/|$)/, service: 'order-service', description: 'Pricing catalog' },
  { pattern: /^\/offers(\/|$)/, service: 'matching-service', description: 'Offers' },
  { pattern: /^\/(trips|reviews)(\/|$)/, service: 'trip-service', description: 'Trips and reviews' },
  { pattern: /^\/(payments|wallet)(\/|$)/, service: 'payment-service', description: 'Payments and wallet' },
  { pattern: /^\/notifications(\/|$)/, service: 'notification-service', description: 'Notifications' },
  { pattern: /^\/disputes(\/|$)/, service: 'admin-service', description: 'Disputes' },
];

export interface PublicRule {
  method: string;
  pattern: RegExp;
}

/** Routes that need no access token (design 8.2 "Public routes"). */
export const PUBLIC_ROUTES: PublicRule[] = [
  { method: 'POST', pattern: /^\/auth\/(register|login|login\/otp|refresh|otp\/send|otp\/verify|forgot-password|reset-password)\/?$/ },
  { method: 'POST', pattern: /^\/auth\/google(\/callback|\/verify-phone)?\/?$/ },
  { method: 'GET', pattern: /^\/auth\/google\/(url|callback)\/?$/ },
  { method: 'GET', pattern: /^\/pricing\/catalog\/?$/ },
  { method: 'POST', pattern: /^\/payments\/webhooks\/chapa\/?$/ },
  /** Chapa browser redirect after checkout (old GET /payments/callback, kept). */
  { method: 'GET', pattern: /^\/payments\/callback\/?$/ },
];

export function resolveRoute(path: string, method: string): RouteRule | undefined {
  return ROUTES.find((r) => r.pattern.test(path) && (!r.methods || r.methods.includes(method)));
}

export function isPublicRoute(path: string, method: string): boolean {
  if (method === 'OPTIONS') return true;
  return PUBLIC_ROUTES.some((r) => r.method === method && r.pattern.test(path));
}

/** Stricter rate limits on /auth/* and /payments/* (design 5.1). */
export function rateLimitBucket(path: string): 'auth' | 'payments' | 'default' {
  if (path.startsWith('/auth/')) return 'auth';
  if (path.startsWith('/payments/')) return 'payments';
  return 'default';
}
