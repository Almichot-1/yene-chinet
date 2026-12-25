import { Injectable } from '@nestjs/common';
import { InternalClient } from '@yc/auth-kit';
import { ServiceName, serviceUrl } from '@yc/config';
import { config } from '../config';
import { logger } from '../infra/messaging.module';

const client = (target: ServiceName) =>
  new InternalClient({ caller: config.SERVICE_NAME, target, baseUrl: serviceUrl(target), secret: config.INTERNAL_SERVICE_SECRET });

async function soft<T>(what: string, fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (err: any) {
    logger.warn({ what, err: err?.message }, 'Upstream lookup failed');
    return fallback;
  }
}

export interface Contact {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  locale: string | null;
  role: string;
}

/** Read-only lookups used to resolve recipients and languages. All fail soft. */
@Injectable()
export class Upstreams {
  private readonly identity = client('identity-service');
  private readonly orders = client('order-service');
  private readonly fleet = client('fleet-service');
  private readonly customer = client('customer-service');
  private readonly realtime = new InternalClient({
    caller: config.SERVICE_NAME,
    target: 'realtime-gateway',
    baseUrl: process.env.REALTIME_GATEWAY_URL ?? serviceUrl('realtime-gateway'),
    secret: config.INTERNAL_SERVICE_SECRET,
    retries: 0,
  });

  contact(userId: string): Promise<Contact | null> {
    return soft('identity.contact', () => this.identity.get<Contact>(`/internal/users/${userId}/contact`), null);
  }

  order(orderId: string): Promise<{ customerId: string; driverId?: string | null; requestNo?: string } | null> {
    return soft('order.get', () => this.orders.get(`/internal/orders/${orderId}`), null);
  }

  org(orgId: string): Promise<{ ownerUserId: string } | null> {
    return soft('fleet.org', () => this.fleet.get(`/internal/orgs/${orgId}`), null);
  }

  orgDrivers(orgId: string): Promise<string[]> {
    return soft('fleet.drivers', () => this.fleet.get<string[]>(`/internal/orgs/${orgId}/drivers`), []);
  }

  customerProfile(userId: string): Promise<{ preferredLanguage?: string; notificationsEnabled?: boolean } | null> {
    return soft('customer.get', () => this.customer.get(`/internal/customers/${userId}`), null);
  }

  /** One page of account ids for a role (broadcasts). */
  async usersByRole(role: string, page: number): Promise<string[]> {
    const rows = await soft<any[]>('identity.list', () => this.identity.get(`/internal/users?role=${role}&status=ACTIVE&page=${page}&limit=100`), []);
    return Array.isArray(rows) ? rows.map((r) => r.id) : [];
  }

  /** In-app push through the Realtime Gateway. Fail soft (design: callers ignore errors). */
  async emit(rooms: string[], event: string, payload: unknown): Promise<void> {
    await soft('realtime.emit', () => this.realtime.post('/internal/realtime/emit', { rooms, event, payload }), null);
  }
}
