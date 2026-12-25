import { Injectable } from '@nestjs/common';
import { InternalClient } from '@yc/auth-kit';
import { ServiceName, serviceUrl } from '@yc/config';
import { config } from '../config';

const client = (target: ServiceName) =>
  new InternalClient({ caller: config.SERVICE_NAME, target, baseUrl: serviceUrl(target), secret: config.INTERNAL_SERVICE_SECRET });

/** Order snapshot fields this service uses (CONVENTIONS §7 order-service). */
export interface OrderSnapshot {
  id: string;
  customerId: string;
  status: string;
  driverId?: string | null;
  tripId?: string | null;
  quote: {
    subtotalSantim: number;
    vatSantim: number;
    platformFeeSantim: number;
    totalSantim: number;
    currency?: string;
  };
}

export interface UserContact {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
}

export interface DriverInfo {
  driverId: string;
  approved: boolean;
  kycStatus?: string;
}

/** Sync calls to other services. Wrapped so tests can replace them. */
@Injectable()
export class PeerClients {
  private readonly order = client('order-service');
  private readonly identity = client('identity-service');
  private readonly supply = client('supply-service');
  private readonly trip = client('trip-service');

  getOrder(orderId: string): Promise<OrderSnapshot> {
    return this.order.get<OrderSnapshot>(`/internal/orders/${orderId}`);
  }

  async getContact(userId: string): Promise<UserContact | null> {
    try {
      return await this.identity.get<UserContact>(`/internal/users/${userId}/contact`);
    } catch {
      return null;
    }
  }

  getDriver(driverId: string): Promise<DriverInfo> {
    return this.supply.get<DriverInfo>(`/internal/drivers/${driverId}`);
  }

  /** Trip counts for the old earnings summary. Fail soft. */
  async getDriverTripStats(driverId: string): Promise<Record<string, number> | null> {
    try {
      return await this.trip.get<Record<string, number>>(`/internal/trips/stats`, { params: { driverId } });
    } catch {
      return null;
    }
  }
}
