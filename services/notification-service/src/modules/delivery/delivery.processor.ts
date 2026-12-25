import { Inject, Injectable } from '@nestjs/common';
import { Outbox } from '@yc/kafka-kit';
import { RealtimeEvents, Rooms } from '@yc/events';
import { PrismaService } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import { Upstreams } from '../../common/clients';
import { EMAIL_SENDER, EmailSender, PUSH_SENDER, PushSender, SMS_SENDER, SendResult, SmsSender } from './providers';

export type ProcessOutcome = 'sent' | 'skipped' | 'dead' | 'noop';

/** Builds the FCM data map the apps understand (driver app: type `new_offer`, route allowlist). */
export function pushData(templateKey: string, data: Record<string, unknown>, messageId: string): Record<string, string> {
  const out: Record<string, string> = { messageId, templateKey, type: templateKey === 'offer_new' ? 'new_offer' : templateKey };
  for (const k of ['orderId', 'tripId', 'offerId', 'shipmentId', 'freightRequestId', 'route', 'rating', 'disputeId', 'withdrawalId']) {
    const v = data[k];
    if (v !== undefined && v !== null && ['string', 'number', 'boolean'].includes(typeof v)) out[k] = String(v);
  }
  return out;
}

/**
 * Sends one delivery. Throws on a retryable failure; on the final attempt the
 * delivery becomes DEAD, a dead_letters row is written and notification.failed
 * is published (design 5.11: 3 tries with backoff, then dead-letter and alert).
 */
@Injectable()
export class DeliveryProcessor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: Outbox,
    private readonly upstreams: Upstreams,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    @Inject(PUSH_SENDER) private readonly push: PushSender,
    @Inject(EMAIL_SENDER) private readonly email: EmailSender,
  ) {}

  async process(deliveryId: string, opts: { final: boolean }): Promise<ProcessOutcome> {
    const d = await this.prisma.delivery.findUnique({ where: { id: deliveryId }, include: { message: true } });
    if (!d || ['SENT', 'DEAD', 'SKIPPED'].includes(d.status)) return 'noop';
    const msg = d.message;
    const data = (msg.data ?? {}) as Record<string, unknown>;

    try {
      if ((d.channel === 'sms' || d.channel === 'email') && d.destination) {
        const suppressed = await this.prisma.suppressionEntry.findUnique({ where: { channel_address: { channel: d.channel, address: d.destination } } });
        if (suppressed) return this.finish(d.id, msg, d.channel, { skipped: true, detail: 'suppressed' });
      }
      let result: SendResult;
      switch (d.channel) {
        case 'in_app':
          if (msg.userId) {
            await this.upstreams.emit([Rooms.user(msg.userId)], RealtimeEvents.NOTIFICATION_NEW, {
              messageId: msg.id,
              templateKey: msg.templateKey,
              title: msg.title,
              body: msg.body,
              type: msg.type,
              data,
            });
          }
          result = { providerRef: 'inbox' };
          break;
        case 'push': {
          if (!msg.userId) {
            result = { skipped: true, detail: 'no user' };
            break;
          }
          const tokens = await this.prisma.deviceToken.findMany({ where: { userId: msg.userId }, select: { token: true } });
          result = await this.push.send(tokens.map((t) => t.token), msg.title, msg.body, pushData(msg.templateKey, data, msg.id), msg.templateKey === 'offer_new');
          if (result.invalidTokens?.length) await this.prisma.deviceToken.deleteMany({ where: { token: { in: result.invalidTokens } } });
          break;
        }
        case 'sms':
          if (!d.destination) {
            result = { skipped: true, detail: 'no phone number' };
            break;
          }
          result = await this.sms.send(d.destination, msg.title && msg.templateKey !== 'otp_code' ? `${msg.title}: ${msg.body}` : msg.body);
          break;
        case 'email':
          if (!d.destination) {
            result = { skipped: true, detail: 'no email address' };
            break;
          }
          result = await this.email.send(d.destination, msg.title, msg.body);
          break;
        default:
          result = { skipped: true, detail: `unknown channel ${d.channel}` };
      }
      return this.finish(d.id, msg, d.channel, result);
    } catch (err: any) {
      const error = String(err?.message ?? err).slice(0, 500);
      if (!opts.final) {
        await this.prisma.delivery.update({ where: { id: d.id }, data: { status: 'FAILED', attempts: { increment: 1 }, lastError: error } });
        throw err;
      }
      await this.prisma.$transaction(async (tx) => {
        await tx.delivery.update({ where: { id: d.id }, data: { status: 'DEAD', attempts: { increment: 1 }, lastError: error } });
        await tx.deadLetter.create({ data: { deliveryId: d.id, channel: d.channel, error, payload: { messageId: msg.id, templateKey: msg.templateKey, userId: msg.userId } } });
        if (msg.userId) {
          await this.outbox.add(tx, 'notification.failed', { messageId: msg.id, userId: msg.userId, channel: d.channel, templateKey: msg.templateKey, error }, {
            aggregateId: msg.id,
            aggregateType: 'message',
          });
        }
      });
      // Alert: structured error log, picked up by Alertmanager rules on dead-letters.
      logger.error({ alert: 'NOTIFICATION_DEAD_LETTER', deliveryId: d.id, channel: d.channel, templateKey: msg.templateKey }, 'Delivery moved to dead-letter table');
      await this.redactOtp(msg);
      return 'dead';
    }
  }

  /** OTP codes are never kept: the rendered text is blanked once delivery is final. */
  private async redactOtp(msg: { id: string; templateKey: string }): Promise<void> {
    if (msg.templateKey !== 'otp_code') return;
    await this.prisma.message.update({ where: { id: msg.id }, data: { body: '[redacted]' } }).catch(() => undefined);
  }

  private async finish(id: string, msg: { id: string; userId: string | null; templateKey: string }, channel: string, result: SendResult): Promise<ProcessOutcome> {
    if (result.skipped) {
      await this.prisma.delivery.update({ where: { id }, data: { status: 'SKIPPED', attempts: { increment: 1 }, lastError: result.detail ?? null } });
      await this.redactOtp(msg);
      return 'skipped';
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.delivery.update({ where: { id }, data: { status: 'SENT', attempts: { increment: 1 }, providerRef: result.providerRef ?? null, sentAt: new Date(), lastError: null } });
      if (msg.userId && channel !== 'in_app') {
        await this.outbox.add(tx, 'notification.sent', { messageId: msg.id, userId: msg.userId, channel, templateKey: msg.templateKey }, {
          aggregateId: msg.id,
          aggregateType: 'message',
        });
      }
    });
    await this.redactOtp(msg);
    return 'sent';
  }
}
