import { Injectable } from '@nestjs/common';
import { InternalClient } from '@yc/auth-kit';
import { ServiceName, serviceUrl } from '@yc/config';
import { config } from '../config';
import { logger } from '../infra/messaging.module';

const client = (target: ServiceName) =>
  new InternalClient({ caller: config.SERVICE_NAME, target, baseUrl: serviceUrl(target), secret: config.INTERNAL_SERVICE_SECRET });

/** Fail-soft wrapper: returns `fallback` on any upstream error (design 6.1 "degrade"). */
async function soft<T>(what: string, fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (err: any) {
    logger.warn({ what, err: err?.message }, 'Upstream call failed (degraded)');
    return fallback;
  }
}

/** Sync REST calls Fleet makes to other services (CONVENTIONS §7). */
@Injectable()
export class Upstreams {
  readonly identity = client('identity-service');
  readonly supply = client('supply-service');
  readonly order = client('order-service');
  readonly trip = client('trip-service');
  readonly payment = client('payment-service');
  readonly notification = client('notification-service');

  setAccountOrg(userId: string, orgId: string | null) {
    return soft('identity.setOrg', () => this.identity.patch(`/internal/users/${userId}/org`, { orgId }).then(() => true), false);
  }

  lookupUserByPhone(phone: string) {
    return soft<any | null>('identity.lookup', () => this.identity.get(`/internal/users/lookup?phone=${encodeURIComponent(phone)}`), null);
  }

  getAccount(userId: string) {
    return soft<any | null>('identity.user', () => this.identity.get(`/internal/users/${userId}`), null);
  }

  listAccounts(ids: string[]) {
    if (!ids.length) return Promise.resolve([] as any[]);
    return soft<any[]>('identity.list', () => this.identity.get(`/internal/users?ids=${ids.join(',')}&limit=${Math.min(100, ids.length)}`), []);
  }

  getDriver(driverId: string) {
    return soft<any | null>('supply.driver', () => this.supply.get(`/internal/drivers/${driverId}`), null);
  }

  onlineDrivers() {
    return soft<any[]>('supply.online', () => this.supply.get('/internal/drivers/online'), []);
  }

  activeTrips() {
    return soft<any[]>('trip.active', () => this.trip.get('/internal/trips/active'), []);
  }

  /** Throws (not soft): the assignment must report the real Order answer. */
  assignOrder(orderId: string, body: { driverId: string; truckId: string; orgId: string }) {
    return this.order.post(`/internal/orders/${orderId}/assign`, body);
  }

  notify(body: Record<string, unknown>) {
    return soft('notification.send', () => this.notification.post('/internal/notifications', body), null);
  }
}
