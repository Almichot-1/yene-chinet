import { Injectable } from '@nestjs/common';
import { InternalClient } from '@yc/auth-kit';
import { serviceUrl } from '@yc/config';
import { AnyEventEnvelope } from '@yc/events';
import { config, logger } from '../config';
import { OrderInfo } from './event-mapping';
import { Lru } from './lru';

/**
 * Remembers who belongs to an order (customer, driver, org) from events and from
 * order-service lookups. Also remembers driver → org for fleet rooms. No database (edge service).
 */
@Injectable()
export class OrderDirectory {
  private readonly orders = new Lru<string, OrderInfo>(20_000);
  private readonly driverOrg = new Lru<string, string>(20_000);
  private readonly client = new InternalClient({
    caller: config.SERVICE_NAME,
    target: 'order-service',
    baseUrl: serviceUrl('order-service'),
    secret: config.INTERNAL_SERVICE_SECRET,
    timeoutMs: config.ORDER_LOOKUP_TIMEOUT_MS,
    retries: 0,
  });

  remember(orderId: string, info: OrderInfo): OrderInfo {
    const merged = { ...(this.orders.get(orderId) ?? {}), ...Object.fromEntries(Object.entries(info).filter(([, v]) => v !== undefined && v !== null)) };
    this.orders.set(orderId, merged);
    if (merged.driverId && merged.orgId) this.driverOrg.set(merged.driverId, merged.orgId);
    return merged;
  }

  /** Learns from an event before it is mapped. */
  learn(e: AnyEventEnvelope): void {
    const p = e.payload as Record<string, any>;
    if (typeof p.orderId === 'string') {
      this.remember(p.orderId, { customerId: p.customerId, driverId: p.driverId, orgId: p.orgId });
    }
  }

  orgOfDriver(driverId: string): string | undefined {
    return this.driverOrg.get(driverId);
  }

  cached(orderId: string): OrderInfo | undefined {
    return this.orders.get(orderId);
  }

  /** Cached info, or a lookup at order-service (fail soft: returns null). */
  async lookup(orderId: string, needPoints = false): Promise<OrderInfo | null> {
    const cached = this.orders.get(orderId);
    if (cached && cached.customerId && (!needPoints || cached.pickup)) return cached;
    try {
      const o = await this.client.get<any>(`/internal/orders/${orderId}`);
      return this.remember(orderId, { customerId: o.customerId, driverId: o.driverId, orgId: o.orgId, pickup: o.pickup, dropoff: o.dropoff });
    } catch (err: any) {
      logger.debug({ orderId, err: err?.message }, 'Order lookup failed');
      return cached ?? null;
    }
  }
}
