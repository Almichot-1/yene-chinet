import { Injectable } from '@nestjs/common';
import { AuthUser } from '@yc/auth-kit';
import { PageParams } from '@yc/contracts';
import { AnyEventEnvelope } from '@yc/events';
import { Outbox } from '@yc/kafka-kit';
import { getRequestContext } from '@yc/observability';
import { PrismaService, Tx } from '../../infra/prisma.service';
import { actorFromPayload, isSensitiveAction, summarize, visibilityFilter } from './audit.policy';

export interface ActionContext {
  actor: AuthUser;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

export interface RecordActionInput {
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
}

export const actionContext = (req: any, actor: AuthUser): ActionContext => ({
  actor,
  ip: req?.ip ?? null,
  userAgent: (req?.headers?.['user-agent'] as string | undefined)?.slice(0, 300) ?? null,
  requestId: req?.requestId ?? getRequestContext()?.requestId ?? null,
});

/**
 * Audit trail (design 5.12). Append-only by construction: this service only
 * ever INSERTs into audit_logs, and a DB trigger rejects UPDATE/DELETE/TRUNCATE.
 */
@Injectable()
export class AuditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: Outbox,
  ) {}

  /**
   * One audit row per admin action + `admin.action_performed` in the outbox,
   * inside the caller's transaction when given (so the row commits with the change).
   */
  async record(ctx: ActionContext, input: RecordActionInput, tx?: Tx): Promise<void> {
    const run = async (db: Tx) => {
      await db.auditLog.create({
        data: {
          source: 'ADMIN_ACTION',
          actorId: ctx.actor.id,
          actorRole: ctx.actor.role,
          action: input.action,
          entityType: input.entityType ?? null,
          entityId: input.entityId ?? null,
          before: summarize(input.before) as any,
          after: summarize(input.after) as any,
          ip: ctx.ip ?? null,
          userAgent: ctx.userAgent ?? null,
          requestId: ctx.requestId ?? null,
          reason: input.reason ?? null,
          sensitive: isSensitiveAction(input.action),
        },
      });
      await db.adminProfile.upsert({
        where: { userId: ctx.actor.id },
        create: { userId: ctx.actor.id, role: ctx.actor.role },
        update: { role: ctx.actor.role, lastActiveAt: new Date() },
      });
      await this.outbox.add(
        db,
        'admin.action_performed',
        { actorId: ctx.actor.id, action: input.action, entityType: input.entityType ?? null, entityId: input.entityId ?? null },
        { aggregateId: input.entityId ?? ctx.actor.id, aggregateType: input.entityType ?? 'admin' },
      );
    };
    return tx ? run(tx) : this.prisma.$transaction(run);
  }

  /** Compact copy of a domain event (design 5.12). Duplicate eventIds are ignored. */
  async recordEvent(envelope: AnyEventEnvelope, topic: string | null): Promise<'stored' | 'duplicate' | 'skipped'> {
    // Our own action events already have their ADMIN_ACTION row.
    if (envelope.producer === 'admin-service' && envelope.eventType === 'admin.action_performed') return 'skipped';
    const payload = envelope.payload as unknown as Record<string, unknown>;
    try {
      await this.prisma.auditLog.create({
        data: {
          source: 'EVENT',
          actorId: actorFromPayload(payload),
          action: envelope.eventType,
          entityType: envelope.aggregateType ?? null,
          entityId: envelope.aggregateId ?? null,
          after: summarize(payload) as any,
          requestId: envelope.correlationId ?? null,
          sensitive: isSensitiveAction(envelope.eventType),
          eventId: envelope.eventId,
          topic,
          eventType: envelope.eventType,
          occurredAt: new Date(envelope.occurredAt),
        },
      });
      return 'stored';
    } catch (err: any) {
      if (err?.code === 'P2002') return 'duplicate';
      throw err;
    }
  }

  async list(
    viewerRole: string,
    filter: { actorId?: string; action?: string; entityType?: string; entityId?: string; source?: string; from?: string; to?: string; search?: string },
    page: PageParams,
  ) {
    const where: any = { ...visibilityFilter(viewerRole) };
    if (filter.actorId) where.actorId = filter.actorId;
    if (filter.action) where.action = filter.action;
    if (filter.entityType) where.entityType = filter.entityType;
    if (filter.entityId) where.entityId = filter.entityId;
    if (filter.source) where.source = filter.source;
    if (filter.from || filter.to) {
      where.createdAt = {
        ...(filter.from ? { gte: new Date(filter.from) } : {}),
        ...(filter.to ? { lte: new Date(filter.to) } : {}),
      };
    }
    if (filter.search) {
      where.OR = [
        { action: { contains: filter.search, mode: 'insensitive' } },
        { entityType: { contains: filter.search, mode: 'insensitive' } },
        { entityId: { contains: filter.search } },
      ];
    }
    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { items, total };
  }
}
