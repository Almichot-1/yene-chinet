import { Outbox } from '@yc/kafka-kit';
import { DeliveryProcessor, pushData } from '../../src/modules/delivery/delivery.processor';
import { DeliveryQueue } from '../../src/modules/delivery/delivery.queue';
import { effectiveChannels } from '../../src/modules/notifications/notifications.service';
import { toMsisdn } from '../../src/modules/delivery/providers';

function db(channel = 'sms', templateKey = 'otp_code') {
  const message = { id: 'm1', userId: '11111111-1111-4111-8111-111111111111', templateKey, title: 'Code', body: 'Your code is 123456', data: {}, type: 'system' };
  const delivery: any = { id: 'd1', messageId: 'm1', channel, status: 'QUEUED', attempts: 0, destination: '+251911223344' };
  const dead: any[] = [];
  const outbox: any[] = [];
  const prisma: any = {
    delivery: {
      findUnique: async () => ({ ...delivery, message }),
      update: async ({ data }: any) => {
        for (const [k, v] of Object.entries(data)) delivery[k] = v && typeof v === 'object' && 'increment' in (v as any) ? delivery[k] + 1 : v;
        return delivery;
      },
    },
    message: { update: async ({ data }: any) => Object.assign(message, data) },
    deadLetter: { create: async ({ data }: any) => dead.push(data) },
    suppressionEntry: { findUnique: async () => null },
    deviceToken: { findMany: async () => [{ token: 'tok-1' }], deleteMany: async () => ({ count: 1 }) },
    outboxEvent: { create: async ({ data }: any) => outbox.push(data) },
    $transaction: async (fn: any) => fn(prisma),
  };
  return { prisma, delivery, message, dead, outbox };
}

const upstreams: any = { emit: async () => undefined };
const okSender = { send: async () => ({ providerRef: 'ref-1' }) };
const failing = () => { let calls = 0; return { calls: () => calls, send: async () => { calls += 1; throw new Error('provider down'); } }; };

describe('channel rules (design 5.11)', () => {
  const off = { notificationsEnabled: false, pushEnabled: true, smsEnabled: true, emailEnabled: true };
  it('OTP and money alerts always go to SMS, even with notifications off', () => {
    expect(effectiveChannels(['in_app', 'push'], 'MONEY', off, true)).toEqual(['in_app', 'sms']);
    expect(effectiveChannels(['push'], 'OTP', { ...off, smsEnabled: false }, true)).toEqual(['sms']);
  });
  it('notifications off keeps only the inbox for general messages', () => {
    expect(effectiveChannels(['in_app', 'push', 'sms'], 'GENERAL', off, true)).toEqual(['in_app']);
  });
  it('no user means no inbox and no push', () => {
    expect(effectiveChannels(['in_app', 'push', 'sms'], 'OTP', null, false)).toEqual(['sms']);
  });
});

describe('DeliveryProcessor', () => {
  it('sends, publishes notification.sent and redacts the OTP text', async () => {
    const { prisma, delivery, message, outbox } = db();
    const p = new DeliveryProcessor(prisma, new Outbox('notification-service'), upstreams, okSender as any, okSender as any, okSender as any);
    expect(await p.process('d1', { final: false })).toBe('sent');
    expect(delivery.status).toBe('SENT');
    expect(outbox[0].eventType).toBe('notification.sent');
    expect(message.body).toBe('[redacted]');
  });

  it('retries 3 times then dead-letters and publishes notification.failed', async () => {
    const { prisma, delivery, dead, outbox } = db('sms', 'payment_received');
    const sms = failing();
    const p = new DeliveryProcessor(prisma, new Outbox('notification-service'), upstreams, sms as any, okSender as any, okSender as any);
    const queue = new DeliveryQueue(p);
    const result = await queue.runInline('d1', async () => undefined);
    expect(result).toBe('dead');
    expect(sms.calls()).toBe(3);
    expect(delivery.status).toBe('DEAD');
    expect(delivery.attempts).toBe(3);
    expect(dead).toHaveLength(1);
    expect(outbox.map((o) => o.eventType)).toEqual(['notification.failed']);
  });

  it('push with no configured provider is SKIPPED, not failed', async () => {
    const { prisma, delivery } = db('push', 'offer_new');
    const push = { send: async () => ({ skipped: true, detail: 'push not configured' }) };
    const p = new DeliveryProcessor(prisma, new Outbox('notification-service'), upstreams, okSender as any, push as any, okSender as any);
    expect(await p.process('d1', { final: true })).toBe('skipped');
    expect(delivery.status).toBe('SKIPPED');
  });

  it('builds FCM data the driver app understands', () => {
    expect(pushData('offer_new', { offerId: 'o1', route: 'jobRequest', nested: { a: 1 } }, 'm1')).toEqual({ messageId: 'm1', templateKey: 'offer_new', type: 'new_offer', offerId: 'o1', route: 'jobRequest' });
  });

  it('normalizes phones for mySMSEthiopia', () => {
    expect(toMsisdn('+251911223344')).toBe('251911223344');
    expect(toMsisdn('0911223344')).toBe('251911223344');
    expect(() => toMsisdn('123')).toThrow();
  });
});
