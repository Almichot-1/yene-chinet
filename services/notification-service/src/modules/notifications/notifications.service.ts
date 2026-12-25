import { Injectable } from '@nestjs/common';
import { ApiError, LEGACY_ROLE_MAP, PageParams } from '@yc/contracts';
import { config } from '../../config';
import { PrismaService } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import { Upstreams } from '../../common/clients';
import { DeliveryQueue } from '../delivery/delivery.queue';
import { TemplatesService } from '../templates/templates.service';
import type { Channel } from '../templates/templates.seed';
import type { Message, Preference } from '../../../generated/prisma';

export interface SendRequest {
  templateKey: string;
  userId?: string | null;
  to?: { phone?: string | null; email?: string | null } | null;
  channels?: Channel[] | null;
  locale?: string | null;
  data?: Record<string, unknown>;
}

const ALWAYS_SMS: string[] = ['OTP', 'MONEY'];

/**
 * Applies preferences to the requested channels (design 5.11):
 * - notifications off: keep only the in-app inbox,
 * - per-channel switches,
 * - OTP and money alerts always include SMS, even when the user turned messages off.
 */
export function effectiveChannels(requested: Channel[], category: string, pref: Pick<Preference, 'notificationsEnabled' | 'pushEnabled' | 'smsEnabled' | 'emailEnabled'> | null, hasUser: boolean): Channel[] {
  let out = [...new Set(requested)];
  if (pref) {
    if (!pref.notificationsEnabled) out = out.filter((c) => c === 'in_app');
    if (!pref.pushEnabled) out = out.filter((c) => c !== 'push');
    if (!pref.smsEnabled) out = out.filter((c) => c !== 'sms');
    if (!pref.emailEnabled) out = out.filter((c) => c !== 'email');
  }
  if (ALWAYS_SMS.includes(category) && !out.includes('sms')) out.push('sms');
  if (!hasUser) out = out.filter((c) => c !== 'in_app' && c !== 'push');
  return out;
}

export interface InboxItem {
  id: string;
  title: string;
  body: string;
  message: string;
  type: string;
  templateKey: string;
  isRead: boolean;
  read: boolean;
  readAt: string | null;
  orderId: string | null;
  shipmentId: string | null;
  tripId: string | null;
  offerId: string | null;
  data: Record<string, unknown>;
  metadata: Record<string, unknown>;
  createdAt: string;
}

const toInbox = (m: Message): InboxItem => {
  const data = (m.data ?? {}) as Record<string, any>;
  return {
    id: m.id,
    title: m.title,
    body: m.body,
    message: m.body,
    type: m.type,
    templateKey: m.templateKey,
    isRead: !!m.readAt,
    read: !!m.readAt,
    readAt: m.readAt?.toISOString() ?? null,
    orderId: data.orderId ?? null,
    shipmentId: data.shipmentId ?? data.orderId ?? null,
    tripId: data.tripId ?? null,
    offerId: data.offerId ?? null,
    data,
    metadata: data,
    createdAt: m.createdAt.toISOString(),
  };
};

const INBOX = (userId: string) => ({ userId, deletedAt: null, channels: { has: 'in_app' } });

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly templates: TemplatesService,
    private readonly upstreams: Upstreams,
    private readonly queue: DeliveryQueue,
  ) {}

  /** Request a send. Stores the message, queues deliveries, returns at once (never blocks callers). */
  async send(req: SendRequest): Promise<{ messageId: string | null; channels: Channel[] }> {
    const data = { ...(req.data ?? {}) };
    const userId = req.userId ?? null;
    const pref = userId ? await this.prisma.preference.findUnique({ where: { userId } }) : null;
    const contact = userId ? await this.upstreams.contact(userId) : null;
    const tpl = await this.templates.resolve(req.templateKey, data, pref?.language, req.locale, contact?.locale);
    if (!tpl) throw ApiError.unprocessable(`Unknown template ${req.templateKey}`, 'TEMPLATE_NOT_FOUND');

    const channels = effectiveChannels(req.channels?.length ? req.channels : tpl.channels, tpl.category, pref, !!userId);
    if (!channels.length) return { messageId: null, channels };

    const phone = req.to?.phone ?? contact?.phone ?? null;
    const email = req.to?.email ?? contact?.email ?? null;
    // Never keep the OTP code in stored data (the rendered text is blanked after delivery).
    const storedData = { ...data };
    delete storedData.code;

    const message = await this.prisma.message.create({
      data: {
        userId,
        templateKey: tpl.key,
        language: tpl.language,
        type: tpl.inboxType,
        title: tpl.title,
        body: tpl.body,
        data: storedData as any,
        channels,
        deliveries: {
          create: channels.map((channel) => ({
            channel,
            destination: channel === 'sms' ? phone : channel === 'email' ? email : null,
          })),
        },
      },
      include: { deliveries: true },
    });
    await this.queue.enqueue(message.deliveries.map((d) => d.id));
    return { messageId: message.id, channels };
  }

  /** Fire-and-forget variant for event handlers and broadcasts. */
  sendSafe(req: SendRequest): Promise<void> {
    return this.send(req).then(
      () => undefined,
      (err) => logger.warn({ templateKey: req.templateKey, err: err?.message }, 'Notification send failed'),
    );
  }

  // ------------------------------------------------------------------ inbox

  async inbox(userId: string, page: PageParams, unreadOnly = false) {
    const where: any = { ...INBOX(userId), ...(unreadOnly ? { readAt: null } : {}) };
    const [rows, total, unreadCount] = await Promise.all([
      this.prisma.message.findMany({ where, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.message.count({ where }),
      this.prisma.message.count({ where: { ...INBOX(userId), readAt: null } }),
    ]);
    return { items: rows.map(toInbox), total, unreadCount };
  }

  unreadCount(userId: string): Promise<number> {
    return this.prisma.message.count({ where: { ...INBOX(userId), readAt: null } });
  }

  async markRead(userId: string, id: string): Promise<InboxItem> {
    const m = await this.prisma.message.findFirst({ where: { id, ...INBOX(userId) } });
    if (!m) throw ApiError.notFound('Notification not found', 'NOTIFICATION_NOT_FOUND');
    const updated = m.readAt ? m : await this.prisma.message.update({ where: { id }, data: { readAt: new Date() } });
    return toInbox(updated);
  }

  async markAllRead(userId: string): Promise<number> {
    const r = await this.prisma.message.updateMany({ where: { ...INBOX(userId), readAt: null }, data: { readAt: new Date() } });
    return r.count;
  }

  async remove(userId: string, ids: string[]): Promise<number> {
    const r = await this.prisma.message.updateMany({ where: { ...INBOX(userId), id: { in: ids } }, data: { deletedAt: new Date() } });
    return r.count;
  }

  // ------------------------------------------------------------------ devices and preferences

  async registerDevice(userId: string, token: string, deviceType: string) {
    const row = await this.prisma.deviceToken.upsert({
      where: { token },
      create: { userId, token, deviceType },
      update: { userId, deviceType, lastUsedAt: new Date() },
    });
    return { id: row.id, deviceType: row.deviceType };
  }

  async unregisterDevice(userId: string, token: string): Promise<void> {
    await this.prisma.deviceToken.deleteMany({ where: { token, userId } });
  }

  async preferences(userId: string) {
    const p = await this.prisma.preference.findUnique({ where: { userId } });
    return p ?? { userId, notificationsEnabled: true, language: null, pushEnabled: true, smsEnabled: true, emailEnabled: true };
  }

  async updatePreferences(userId: string, input: Partial<Pick<Preference, 'notificationsEnabled' | 'language' | 'pushEnabled' | 'smsEnabled' | 'emailEnabled'>>) {
    return this.prisma.preference.upsert({ where: { userId }, create: { userId, ...input }, update: input });
  }

  // ------------------------------------------------------------------ admin

  /** Broadcast to a role, an org, or a list of users (design 5.11). Recipients are resolved now; sends run in the background. */
  async broadcast(input: { role?: string; orgId?: string; city?: string; userIds?: string[]; title: string; body: string; channels?: Channel[] }) {
    if (input.city) {
      throw ApiError.unprocessable('Broadcast by city is not available: no service exposes users by city yet', 'CITY_FILTER_UNSUPPORTED');
    }
    const recipients = new Set<string>(input.userIds ?? []);
    if (input.orgId) {
      const org = await this.upstreams.org(input.orgId);
      if (org?.ownerUserId) recipients.add(org.ownerUserId);
      for (const id of await this.upstreams.orgDrivers(input.orgId)) recipients.add(id);
    }
    if (input.role) {
      const role = LEGACY_ROLE_MAP[input.role] ?? input.role.toUpperCase();
      for (let page = 1; recipients.size < config.BROADCAST_MAX_RECIPIENTS; page += 1) {
        const ids = await this.upstreams.usersByRole(role, page);
        ids.forEach((id) => recipients.add(id));
        if (ids.length < 100) break;
      }
    }
    if (!recipients.size) throw ApiError.unprocessable('No recipients matched the broadcast', 'NO_RECIPIENTS');
    const list = [...recipients].slice(0, config.BROADCAST_MAX_RECIPIENTS);
    void (async () => {
      for (const userId of list) {
        await this.sendSafe({ templateKey: 'admin_message', userId, channels: input.channels ?? undefined, data: { title: input.title, body: input.body } });
      }
    })();
    return { queued: list.length };
  }

  async log(filter: { status?: string; channel?: string; userId?: string; templateKey?: string }, page: PageParams) {
    const where: any = {};
    if (filter.status) where.status = filter.status.toUpperCase();
    if (filter.channel) where.channel = filter.channel;
    if (filter.userId || filter.templateKey) {
      where.message = { ...(filter.userId ? { userId: filter.userId } : {}), ...(filter.templateKey ? { templateKey: filter.templateKey } : {}) };
    }
    const [rows, total] = await Promise.all([
      this.prisma.delivery.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: page.skip,
        take: page.take,
        include: { message: { select: { id: true, userId: true, templateKey: true, title: true, language: true } }, deadLetter: true },
      }),
      this.prisma.delivery.count({ where }),
    ]);
    // Destinations are masked in the admin view.
    const items = rows.map((r) => ({ ...r, destination: r.destination ? r.destination.replace(/^(.{3}).*(.{2})$/, '$1****$2') : null }));
    return { items, total };
  }
}
