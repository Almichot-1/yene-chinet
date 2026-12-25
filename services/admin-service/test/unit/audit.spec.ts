import { readFileSync } from 'fs';
import { join } from 'path';
import { createEnvelope } from '@yc/events';
import { Outbox } from '@yc/kafka-kit';
import { actorFromPayload, isSensitiveAction, summarize, visibilityFilter } from '../../src/modules/audit/audit.policy';
import { AuditService } from '../../src/modules/audit/audit.service';
import { admin, ctxOf, fakePrisma } from './fakes';

describe('audit visibility', () => {
  it('SUPER_ADMIN sees all rows, ADMIN only non-sensitive', () => {
    expect(visibilityFilter('SUPER_ADMIN')).toEqual({});
    expect(visibilityFilter('ADMIN')).toEqual({ sensitive: false });
  });
  it('classifies sensitive actions', () => {
    expect(isSensitiveAction('SETTINGS_UPDATED')).toBe(true);
    expect(isSensitiveAction('LEDGER_ADJUSTMENT')).toBe(true);
    expect(isSensitiveAction('payment.succeeded')).toBe(true);
    expect(isSensitiveAction('withdrawal.paid')).toBe(true);
    expect(isSensitiveAction('DISPUTE_ASSIGNED')).toBe(false);
    expect(isSensitiveAction('order.created')).toBe(false);
  });
  it('trims large summaries and picks event actors', () => {
    expect(summarize({ a: 'x'.repeat(5000) })).toMatchObject({ truncated: true });
    expect(actorFromPayload({ decidedBy: '11111111-1111-1111-1111-111111111111' })).toBe('11111111-1111-1111-1111-111111111111');
    expect(actorFromPayload({ decidedBy: 'not-a-uuid' })).toBeNull();
  });
});

describe('AuditService (append-only)', () => {
  it('exposes no update or delete operation', () => {
    const methods = Object.getOwnPropertyNames(AuditService.prototype);
    expect(methods.filter((m) => /update|delete|remove|edit|purge/i.test(m))).toEqual([]);
  });

  it('writes one row per admin action with the full audit fields and an admin.action_performed event', async () => {
    const prisma = fakePrisma();
    const svc = new AuditService(prisma, new Outbox('admin-service'));
    await svc.record(ctxOf(admin), { action: 'SETTINGS_UPDATED', entityType: 'system_settings', before: { a: 1 }, after: { a: 2 }, reason: 'tune' });
    expect(prisma.db.audit).toHaveLength(1);
    expect(prisma.db.audit[0]).toMatchObject({
      source: 'ADMIN_ACTION', actorId: admin.id, actorRole: 'ADMIN', action: 'SETTINGS_UPDATED', entityType: 'system_settings',
      before: { a: 1 }, after: { a: 2 }, ip: '127.0.0.1', userAgent: 'jest', requestId: 'req_1', reason: 'tune', sensitive: true,
    });
    expect(prisma.db.outbox[0].eventType).toBe('admin.action_performed');
  });

  it('stores a compact copy of each domain event once', async () => {
    const prisma = fakePrisma();
    const svc = new AuditService(prisma, new Outbox('admin-service'));
    const env = createEnvelope('order.created', { orderId: 'o1', customerId: 'c1', totalSantim: 100 }, { producer: 'order-service', aggregateId: 'o1', aggregateType: 'order' });
    expect(await svc.recordEvent(env, 'yc.order.events')).toBe('stored');
    expect(await svc.recordEvent(env, 'yc.order.events')).toBe('duplicate');
    expect(prisma.db.audit[0]).toMatchObject({ source: 'EVENT', action: 'order.created', entityType: 'order', entityId: 'o1', eventId: env.eventId, sensitive: false });
  });

  it('skips its own admin.action_performed events (already recorded)', async () => {
    const svc = new AuditService(fakePrisma(), new Outbox('admin-service'));
    const env = createEnvelope('admin.action_performed', { actorId: 'a', action: 'X' }, { producer: 'admin-service', aggregateId: 'a', aggregateType: 'admin' });
    expect(await svc.recordEvent(env, null)).toBe('skipped');
  });

  it('the migration installs triggers that block UPDATE, DELETE and TRUNCATE', () => {
    const sql = readFileSync(join(__dirname, '../../prisma/migrations/20261224000001_audit_append_only/migration.sql'), 'utf8');
    expect(sql).toMatch(/BEFORE UPDATE OR DELETE ON "audit_logs"/);
    expect(sql).toMatch(/BEFORE TRUNCATE ON "audit_logs"/);
    expect(sql).toMatch(/RAISE EXCEPTION/);
  });
});
