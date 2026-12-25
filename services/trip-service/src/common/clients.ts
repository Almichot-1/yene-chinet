import { Injectable } from '@nestjs/common';
import { InternalClient } from '@yc/auth-kit';
import { serviceUrl } from '@yc/config';
import { Rooms } from '@yc/events';
import { config } from '../config';
import { logger } from '../infra/messaging.module';

/** Order snapshot returned by order-service GET /internal/orders/:id (CONVENTIONS §7). */
export interface OrderSnapshot {
  id: string;
  requestNo?: string | null;
  customerId: string;
  status: string;
  scheduleType?: string | null;
  pickupSchedule?: string | null;
  pickup: { lat: number; lng: number; label?: string | null; addressLine1?: string | null; city?: string | null; region?: string | null; [k: string]: unknown };
  dropoff: { lat: number; lng: number; label?: string | null; addressLine1?: string | null; city?: string | null; region?: string | null; [k: string]: unknown };
  cargoType?: string | null;
  cargoDescription?: string | null;
  weightKg?: number | null;
  volumeM3?: number | null;
  vehicleCategoryCode?: string | null;
  distanceKm?: number | null;
  quote?: { subtotalSantim?: number; totalSantim?: number; currency?: string } | null;
  driverId?: string | null;
  vehicleId?: string | null;
  tripId?: string | null;
  orgId?: string | null;
}

const client = (target: 'order-service' | 'identity-service' | 'realtime-gateway', timeoutMs = 2000, retries?: number) =>
  new InternalClient({
    caller: config.SERVICE_NAME,
    target,
    baseUrl: serviceUrl(target),
    secret: config.INTERNAL_SERVICE_SECRET,
    timeoutMs,
    retries,
  });

@Injectable()
export class OrderClient {
  private readonly http = client('order-service');
  getOrder(orderId: string): Promise<OrderSnapshot> {
    return this.http.get<OrderSnapshot>(`/internal/orders/${orderId}`);
  }
}

@Injectable()
export class IdentityClient {
  private readonly http = client('identity-service');
  /** Fail soft: contact details are a convenience for the driver/admin views. */
  async contact(userId: string): Promise<{ id: string; fullName: string; phone: string; email: string | null } | null> {
    try {
      return await this.http.get(`/internal/users/${userId}/contact`);
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'Identity contact lookup failed');
      return null;
    }
  }
}

/** Pushes socket messages through the Realtime Gateway. Never throws (design P7 fail soft). */
@Injectable()
export class RealtimeClient {
  private readonly http = client('realtime-gateway', 1000, 0);

  emit(rooms: string[], event: string, payload: unknown): void {
    if (!rooms.length) return;
    this.http.post('/internal/realtime/emit', { rooms, event, payload }).catch((err: any) => {
      logger.debug({ err: err?.message, event }, 'Realtime emit failed');
    });
  }

  tripRooms(trip: { orderId: string }): string[] {
    return [Rooms.order(trip.orderId), Rooms.dispatch()];
  }
}
