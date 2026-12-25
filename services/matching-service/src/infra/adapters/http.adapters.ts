import { InternalClient } from '@yc/auth-kit';
import { serviceUrl } from '@yc/config';
import { ApiError } from '@yc/contracts';
import { config } from '../../config';
import { logger } from '../messaging.module';
import type { EligibilityFilter, EligibleDriver, NotifyPort, OrderPort, OrderSnapshot, RealtimePort, SupplyPort } from '../ports';

const client = (target: 'supply-service' | 'order-service' | 'realtime-gateway' | 'notification-service') =>
  new InternalClient({
    caller: config.SERVICE_NAME,
    target,
    baseUrl: target === 'realtime-gateway' ? process.env.REALTIME_GATEWAY_URL ?? serviceUrl('realtime-gateway') : serviceUrl(target),
    secret: config.INTERNAL_SERVICE_SECRET,
  });

/** supply-service: eligibility and driver locks (design 5.5 internal routes). */
export class HttpSupplyAdapter implements SupplyPort {
  private readonly http = client('supply-service');

  async eligible(driverIds: string[], filter: EligibilityFilter): Promise<EligibleDriver[]> {
    if (driverIds.length === 0) return [];
    const params: Record<string, string> = { ids: driverIds.join(',') };
    if (filter.vehicleCategory) params.vehicleCategory = filter.vehicleCategory;
    if (filter.weightKg != null) params.weightKg = String(filter.weightKg);
    if (filter.volumeM3 != null) params.volumeM3 = String(filter.volumeM3);
    const data = await this.http.get<EligibleDriver[] | { items: EligibleDriver[] }>('/internal/drivers/eligible', { params });
    return Array.isArray(data) ? data : data?.items ?? [];
  }

  async lock(driverId: string, orderId: string, ttlSeconds: number): Promise<boolean> {
    const r = await this.http.post<{ locked: boolean }>(`/internal/drivers/${driverId}/lock`, { orderId, ttlSeconds });
    return !!r?.locked;
  }

  async unlock(driverId: string): Promise<void> {
    try {
      await this.http.delete(`/internal/drivers/${driverId}/lock`);
    } catch (err: any) {
      logger.warn({ driverId, err: err?.message }, 'Driver unlock failed (lock will expire by TTL)');
    }
  }
}

/** order-service snapshot (CONVENTIONS §7). */
export class HttpOrderAdapter implements OrderPort {
  private readonly http = client('order-service');

  async getOrder(orderId: string): Promise<OrderSnapshot | null> {
    try {
      return await this.http.get<OrderSnapshot>(`/internal/orders/${orderId}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null;
      throw err;
    }
  }
}

/** realtime-gateway POST /internal/realtime/emit — fail soft. */
export class HttpRealtimeAdapter implements RealtimePort {
  private readonly http = client('realtime-gateway');

  async emit(rooms: string[], event: string, payload: unknown): Promise<void> {
    try {
      await this.http.post('/internal/realtime/emit', { rooms, event, payload });
    } catch (err: any) {
      logger.debug({ event, err: err?.message }, 'Realtime emit failed (ignored)');
    }
  }
}

/** notification-service POST /internal/notifications — fail soft. */
export class HttpNotifyAdapter implements NotifyPort {
  private readonly http = client('notification-service');

  async notify(userId: string, templateKey: string, data: Record<string, unknown>): Promise<void> {
    try {
      await this.http.post('/internal/notifications', { templateKey, userId, data });
    } catch (err: any) {
      logger.debug({ templateKey, err: err?.message }, 'Notification request failed (ignored)');
    }
  }
}
