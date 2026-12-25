import { resolveRoute, isPublicRoute, rateLimitBucket } from '../../src/routing/route-table';

const svc = (p: string, m = 'GET') => resolveRoute(p, m)?.service;

describe('gateway route table (design 8.2)', () => {
  it.each([
    ['/auth/login', 'identity-service'],
    ['/users/me', 'identity-service'],
    ['/customers/me', 'customer-service'],
    ['/drivers/me', 'supply-service'],
    ['/agents/me/tasks', 'supply-service'],
    ['/kyc/cases', 'supply-service'],
    ['/fleet/orgs/me', 'fleet-service'],
    ['/orders/1', 'order-service'],
    ['/quotes', 'order-service'],
    ['/pricing/catalog', 'order-service'],
    ['/offers/me', 'matching-service'],
    ['/trips/1', 'trip-service'],
    ['/reviews/me', 'trip-service'],
    ['/payments/checkout', 'payment-service'],
    ['/wallet/me', 'payment-service'],
    ['/notifications/me', 'notification-service'],
    ['/disputes/me', 'admin-service'],
  ])('%s -> %s', (path, service) => expect(svc(path)).toBe(service));

  it('routes admin sub-paths to the owning service', () => {
    expect(svc('/admin/kyc/cases')).toBe('supply-service');
    expect(svc('/admin/withdrawals/1/approve', 'POST')).toBe('payment-service');
    expect(svc('/admin/pricing/rates')).toBe('order-service');
    expect(svc('/admin/orgs/1/verify', 'POST')).toBe('fleet-service');
    expect(svc('/admin/users/abc/suspend', 'POST')).toBe('identity-service');
    expect(svc('/admin/users')).toBe('admin-service');
    expect(svc('/admin/dashboard/summary')).toBe('admin-service');
    expect(svc('/admin/disputes')).toBe('admin-service');
  });

  it('sends fleet org orders/trips to Order/Trip', () => {
    expect(svc('/fleet/orgs/o1/orders')).toBe('order-service');
    expect(svc('/fleet/orgs/o1/trips')).toBe('trip-service');
  });

  it('knows the public routes', () => {
    expect(isPublicRoute('/auth/login', 'POST')).toBe(true);
    expect(isPublicRoute('/pricing/catalog', 'GET')).toBe(true);
    expect(isPublicRoute('/payments/webhooks/chapa', 'POST')).toBe(true);
    expect(isPublicRoute('/auth/logout', 'POST')).toBe(false);
    expect(isPublicRoute('/orders', 'POST')).toBe(false);
  });

  it('uses stricter buckets for auth and payments', () => {
    expect(rateLimitBucket('/auth/login')).toBe('auth');
    expect(rateLimitBucket('/payments/checkout')).toBe('payments');
    expect(rateLimitBucket('/orders')).toBe('default');
  });
});
