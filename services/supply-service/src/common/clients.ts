import { Injectable } from '@nestjs/common';
import { InternalClient } from '@yc/auth-kit';
import { serviceUrl } from '@yc/config';
import { config } from '../config';
import { logger } from '../infra/messaging.module';

const client = (target: 'identity-service' | 'payment-service' | 'notification-service') =>
  new InternalClient({ caller: config.SERVICE_NAME, target, baseUrl: serviceUrl(target), secret: config.INTERNAL_SERVICE_SECRET });

export interface IdentityUser {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  role: string;
  status: string;
}

/** Calls to other services (CONVENTIONS §7). */
@Injectable()
export class ServiceClients {
  readonly identity = client('identity-service');
  readonly payment = client('payment-service');
  readonly notification = client('notification-service');

  getUser(userId: string): Promise<IdentityUser> {
    return this.identity.get<IdentityUser>(`/internal/users/${userId}`);
  }

  /** Creates (or returns) an account; accounts made by agents/admins are ACTIVE and get an SMS start link. */
  createAccount(input: { fullName: string; phone: string; role: 'DRIVER' | 'AGENT'; email?: string | null; createdBy: string }) {
    return this.identity.post<{ user: IdentityUser; created: boolean }>('/internal/users', { ...input, sendStartLink: true });
  }

  /** Fail-soft notification (never blocks the caller, design 5.11). */
  async notify(templateKey: string, userId: string, data: Record<string, unknown>): Promise<void> {
    try {
      await this.notification.post('/internal/notifications', { templateKey, userId, data });
    } catch (err: any) {
      logger.warn({ templateKey, err: err?.message }, 'Notification request failed');
    }
  }
}
