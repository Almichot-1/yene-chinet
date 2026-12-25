import { Injectable } from '@nestjs/common';
import { Outbox } from '@yc/kafka-kit';
import { PrismaService } from '../../infra/prisma.service';
import { ActionContext, AuditService } from '../audit/audit.service';
import { DEFAULT_SETTINGS, parseSettingsUpdate } from './settings.policy';

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: Outbox,
  ) {}

  /** GET /admin/settings: settings (defaults + stored) and feature flags. */
  async get() {
    const [rows, flags] = await Promise.all([this.prisma.systemSetting.findMany(), this.prisma.featureFlag.findMany()]);
    const settings: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const r of rows) settings[r.key] = r.value;
    const featureFlags: Record<string, boolean> = {};
    for (const f of flags) featureFlags[f.key] = f.enabled;
    return { ...settings, featureFlags, currency: 'ETB' };
  }

  /** PUT /admin/settings (Super Admin, audited) — design 5.12. */
  async update(ctx: ActionContext, body: unknown, reason?: string) {
    const { settings, featureFlags } = parseSettingsUpdate(body);
    const before = await this.get();
    await this.prisma.$transaction(async (tx) => {
      for (const [key, value] of Object.entries(settings)) {
        await tx.systemSetting.upsert({
          where: { key },
          create: { key, value: value as any, updatedById: ctx.actor.id },
          update: { value: value as any, updatedById: ctx.actor.id },
        });
      }
      for (const [key, enabled] of Object.entries(featureFlags)) {
        await tx.featureFlag.upsert({
          where: { key },
          create: { key, enabled, updatedById: ctx.actor.id },
          update: { enabled, updatedById: ctx.actor.id },
        });
      }
      const keys = [...Object.keys(settings), ...Object.keys(featureFlags).map((k) => `featureFlags.${k}`)];
      if (Object.keys(settings).length) {
        const prev: Record<string, unknown> = {};
        for (const k of Object.keys(settings)) prev[k] = (before as any)[k];
        await this.audit.record(ctx, { action: 'SETTINGS_UPDATED', entityType: 'system_settings', entityId: null, before: prev, after: settings, reason }, tx);
      }
      if (Object.keys(featureFlags).length) {
        const prev: Record<string, unknown> = {};
        for (const k of Object.keys(featureFlags)) prev[k] = before.featureFlags[k] ?? null;
        await this.audit.record(ctx, { action: 'FEATURE_FLAGS_UPDATED', entityType: 'feature_flags', entityId: null, before: prev, after: featureFlags, reason }, tx);
      }
      await this.outbox.add(tx, 'admin.settings_changed', { actorId: ctx.actor.id, keys }, { aggregateId: ctx.actor.id, aggregateType: 'settings' });
    });
    return this.get();
  }
}
