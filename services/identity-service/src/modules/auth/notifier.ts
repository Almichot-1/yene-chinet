import { Injectable } from '@nestjs/common';
import { InternalClient } from '@yc/auth-kit';
import { serviceUrl } from '@yc/config';
import { maskPhone } from '@yc/observability';
import { config } from '../../config';
import { logger } from '../../infra/messaging.module';

/**
 * OTP and start-link SMS go through the Notification Service (it owns the SMS
 * provider, design 3.2 rule 5). The code travels over an internal REST call,
 * never over Kafka. Fail soft: a Notification outage must not block register.
 */
@Injectable()
export class Notifier {
  private readonly client = new InternalClient({
    caller: config.SERVICE_NAME,
    target: 'notification-service',
    baseUrl: config.NOTIFICATION_SERVICE_URL ?? serviceUrl('notification-service'),
    secret: config.INTERNAL_SERVICE_SECRET,
  });

  async sendOtp(phone: string, code: string, opts: { userId?: string; locale?: string; purpose: string }): Promise<boolean> {
    try {
      await this.client.post('/internal/notifications', {
        templateKey: 'otp_code',
        userId: opts.userId ?? null,
        to: { phone },
        channels: ['sms'],
        locale: opts.locale ?? 'en',
        data: { code, purpose: opts.purpose, minutes: config.OTP_TTL_MINUTES },
      });
      return true;
    } catch (err: any) {
      logger.error({ phone: maskPhone(phone), err: err?.message }, 'OTP delivery failed');
      return false;
    }
  }

  async sendStartLink(phone: string, opts: { userId: string; fullName: string; role: string; locale?: string }): Promise<void> {
    try {
      await this.client.post('/internal/notifications', {
        templateKey: 'account_created',
        userId: opts.userId,
        to: { phone },
        channels: ['sms'],
        locale: opts.locale ?? 'en',
        data: { name: opts.fullName, role: opts.role },
      });
    } catch (err: any) {
      logger.warn({ phone: maskPhone(phone), err: err?.message }, 'Start-link SMS failed');
    }
  }
}
