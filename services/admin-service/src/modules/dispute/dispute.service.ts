import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { AuthUser, isAdmin, isSuperAdmin } from '@yc/auth-kit';
import { ApiError, DisputeStatus, PageParams, Roles } from '@yc/contracts';
import { Outbox } from '@yc/kafka-kit';
import { FilePolicyError } from '@yc/storage-kit';
import { config } from '../../config';
import { ClientsService } from '../../infra/clients.service';
import { logger } from '../../infra/messaging.module';
import { PrismaService } from '../../infra/prisma.service';
import { StorageService } from '../../infra/storage.provider';
import { ActionContext, AuditService } from '../audit/audit.service';
import {
  DEFAULT_DISPUTE_REASONS,
  FINAL_DISPUTE_STATUSES,
  OPEN_DISPUTE_STATUSES,
  assertCanOpenDispute,
  computeResolution,
  isAllowedEvidenceKey,
  mapLegacyDisputeStatus,
} from './dispute.policy';

interface OrderSnapshot {
  id: string;
  customerId: string;
  driverId?: string | null;
  tripId?: string | null;
  status: string;
  quote?: { totalSantim?: number; subtotalSantim?: number } | null;
  updatedAt?: string;
}

interface TripSnapshot {
  id: string;
  orderId?: string;
  driverId?: string | null;
  status?: string;
  deliveredAt?: string | null;
  deliveryConfirmedAt?: string | null;
  completedAt?: string | null;
  updatedAt?: string | null;
}

const DISPUTE_INCLUDE = {
  evidence: { orderBy: { createdAt: 'asc' as const } },
  messages: { orderBy: { createdAt: 'asc' as const } },
  resolution: true,
};

@Injectable()
export class DisputeService implements OnApplicationBootstrap {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: Outbox,
    private readonly audit: AuditService,
    private readonly clients: ClientsService,
    private readonly storage: StorageService,
  ) {}

  /** Seeds the dispute reasons (idempotent). */
  async onApplicationBootstrap(): Promise<void> {
    try {
      for (const r of DEFAULT_DISPUTE_REASONS) {
        await this.prisma.disputeReason.upsert({ where: { code: r.code }, create: r, update: {} });
      }
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'Could not seed dispute reasons');
    }
  }

  async reasons() {
    return this.prisma.disputeReason.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } });
  }

  // ------------------------------------------------------------------ parties

  private async loadOrder(orderId: string): Promise<OrderSnapshot> {
    const order = await this.clients.internal('order-service').get<OrderSnapshot>(`/internal/orders/${orderId}`);
    if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    return order;
  }

  private async loadTripByOrder(orderId: string): Promise<TripSnapshot | null> {
    try {
      return await this.clients.internal('trip-service').get<TripSnapshot>(`/internal/trips/by-order/${orderId}`);
    } catch (err: any) {
      if (err instanceof ApiError && err.status === 404) return null;
      throw err;
    }
  }

  private async resolveOrderId(input: { orderId?: string; tripId?: string }): Promise<string> {
    if (input.orderId) return input.orderId;
    const trip = await this.clients.internal('trip-service').get<TripSnapshot>(`/internal/trips/${input.tripId}`);
    if (!trip?.orderId) throw ApiError.notFound('Trip not found', 'TRIP_NOT_FOUND');
    return trip.orderId;
  }

  // ------------------------------------------------------------------ party actions

  async open(
    user: AuthUser,
    input: { orderId?: string; tripId?: string; reason?: string; reasonCode?: string; note?: string; description?: string; evidenceFileIds?: string[] },
  ) {
    const orderId = await this.resolveOrderId(input);
    const order = await this.loadOrder(orderId);
    const trip = await this.loadTripByOrder(orderId);
    const driverId = order.driverId ?? trip?.driverId ?? null;
    const reasonCode = (input.reasonCode ?? input.reason)!.trim();

    const [validReasons, existing] = await Promise.all([
      this.reasons().then((r) => r.map((x) => x.code)),
      this.prisma.dispute.findFirst({ where: { orderId, openedById: user.id, status: { in: OPEN_DISPUTE_STATUSES } }, select: { id: true } }),
    ]);
    const deliveredAtRaw = trip?.deliveryConfirmedAt ?? trip?.deliveredAt ?? trip?.completedAt ?? (order.status === 'DELIVERED' ? order.updatedAt : null);
    const openedByRole = assertCanOpenDispute({
      orderStatus: order.status,
      deliveredAt: deliveredAtRaw ? new Date(deliveredAtRaw) : null,
      now: new Date(),
      windowHours: config.DISPUTE_WINDOW_HOURS,
      isCustomer: order.customerId === user.id,
      isDriver: !!driverId && driverId === user.id,
      hasOpenDisputeByOpener: !!existing,
      reasonCode,
      validReasons,
    });

    const evidenceKeys = input.evidenceFileIds ?? [];
    const verified = await this.verifyEvidence(evidenceKeys, { userId: user.id });

    const dispute = await this.prisma.$transaction(async (tx) => {
      const d = await tx.dispute.create({
        data: {
          orderId,
          tripId: trip?.id ?? order.tripId ?? null,
          customerId: order.customerId,
          driverId,
          openedById: user.id,
          openedByRole,
          reasonCode,
          description: input.note ?? input.description ?? null,
          orderStatusAtOpen: order.status,
          orderTotalSantim: order.quote?.totalSantim ?? null,
          driverEarningSantim: order.quote?.subtotalSantim ?? null,
          evidence: { create: verified.map((v) => ({ fileKey: v.key, contentType: v.contentType, sizeBytes: v.sizeBytes, uploadedById: user.id })) },
        },
        include: DISPUTE_INCLUDE,
      });
      await this.outbox.add(
        tx,
        'admin.dispute_opened',
        { disputeId: d.id, orderId, openedBy: user.id, tripId: d.tripId },
        { aggregateId: orderId, aggregateType: 'dispute' },
      );
      return d;
    });
    return this.toView(dispute);
  }

  async listMine(user: AuthUser, page: PageParams, status?: string) {
    const where: any = { OR: [{ openedById: user.id }, { customerId: user.id }, { driverId: user.id }] };
    if (status) where.status = status;
    const [items, total] = await Promise.all([
      this.prisma.dispute.findMany({ where, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take, include: { resolution: true } }),
      this.prisma.dispute.count({ where }),
    ]);
    return { items: items.map((d) => this.toView(d as any)), total };
  }

  private canView(user: AuthUser, d: { openedById: string; customerId: string | null; driverId: string | null }): boolean {
    return isAdmin(user) || d.openedById === user.id || d.customerId === user.id || d.driverId === user.id;
  }

  async get(user: AuthUser, id: string) {
    const d = await this.prisma.dispute.findUnique({ where: { id }, include: DISPUTE_INCLUDE });
    if (!d || !this.canView(user, d)) throw ApiError.notFound('Dispute not found', 'DISPUTE_NOT_FOUND');
    const view = this.toView(d);
    // Short-lived signed URLs for evidence files.
    const evidence = await Promise.all(
      d.evidence.map(async (e) => ({
        ...e,
        url: await this.storage.presignDownload(e.fileKey).catch(() => null),
      })),
    );
    return { ...view, evidence };
  }

  async addMessage(user: AuthUser, id: string, body: string | undefined, evidenceKeys: string[], ctx?: ActionContext) {
    const d = await this.prisma.dispute.findUnique({ where: { id } });
    if (!d || !this.canView(user, d)) throw ApiError.notFound('Dispute not found', 'DISPUTE_NOT_FOUND');
    if (FINAL_DISPUTE_STATUSES.includes(d.status)) throw ApiError.unprocessable('This dispute is closed', 'DISPUTE_CLOSED');
    const verified = await this.verifyEvidence(evidenceKeys, { disputeId: id, userId: user.id });
    const msg = await this.prisma.$transaction(async (tx) => {
      const m = await tx.disputeMessage.create({
        data: { disputeId: id, authorId: user.id, authorRole: user.role, body: body ?? '', evidenceKeys: verified.map((v) => v.key) },
      });
      for (const v of verified) {
        await tx.disputeEvidence.upsert({
          where: { disputeId_fileKey: { disputeId: id, fileKey: v.key } },
          create: { disputeId: id, fileKey: v.key, contentType: v.contentType, sizeBytes: v.sizeBytes, uploadedById: user.id },
          update: {},
        });
      }
      if (ctx && isAdmin(user)) {
        await this.audit.record(ctx, { action: 'DISPUTE_MESSAGE_ADDED', entityType: 'dispute', entityId: id, after: { messageId: m.id } }, tx);
      }
      return m;
    });
    return msg;
  }

  async presignEvidence(user: AuthUser, disputeId: string | null, input: { contentType: string; sizeBytes: number }) {
    if (disputeId) {
      const d = await this.prisma.dispute.findUnique({ where: { id: disputeId } });
      if (!d || !this.canView(user, d)) throw ApiError.notFound('Dispute not found', 'DISPUTE_NOT_FOUND');
    }
    try {
      return await this.storage.presignUpload({
        kind: 'document',
        prefix: disputeId ? `disputes/${disputeId}` : 'disputes/pending',
        ownerId: user.id,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
      });
    } catch (err) {
      if (err instanceof FilePolicyError) throw ApiError.badRequest(err.message, undefined, err.code);
      throw err;
    }
  }

  private async verifyEvidence(keys: string[], opts: { disputeId?: string; userId: string }) {
    const out: { key: string; contentType: string; sizeBytes: number }[] = [];
    for (const key of [...new Set(keys)]) {
      if (!isAllowedEvidenceKey(key, opts)) throw ApiError.badRequest('Evidence file does not belong to this upload', { key }, 'INVALID_EVIDENCE_FILE');
      try {
        const v = await this.storage.verifyUploaded(key, 'document');
        out.push({ key, ...v });
      } catch (err) {
        if (err instanceof FilePolicyError) throw ApiError.badRequest(err.message, { key }, err.code);
        throw ApiError.badRequest('Evidence file was not uploaded', { key }, 'EVIDENCE_NOT_FOUND');
      }
    }
    return out;
  }

  // ------------------------------------------------------------------ admin actions

  async adminList(q: { status?: string; complainant?: string; orderId?: string; assignedToId?: string }, page: PageParams) {
    const where: any = {};
    if (q.status) where.status = this.normalizeStatusFilter(q.status);
    if (q.complainant) where.openedByRole = q.complainant.toUpperCase();
    if (q.orderId) where.orderId = q.orderId;
    if (q.assignedToId) where.assignedToId = q.assignedToId;
    const [items, total] = await Promise.all([
      this.prisma.dispute.findMany({ where, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take, include: { resolution: true } }),
      this.prisma.dispute.count({ where }),
    ]);
    return { items: items.map((d) => this.toView(d as any)), total };
  }

  private normalizeStatusFilter(status: string): string | { in: string[] } {
    const legacy: Record<string, string | { in: string[] }> = {
      open: DisputeStatus.OPEN,
      investigating: { in: [DisputeStatus.ASSIGNED, DisputeStatus.ESCALATED] },
      resolved: DisputeStatus.RESOLVED,
      rejected: DisputeStatus.CLOSED,
    };
    return legacy[status] ?? status.toUpperCase();
  }

  private async getOrThrow(id: string) {
    const d = await this.prisma.dispute.findUnique({ where: { id }, include: DISPUTE_INCLUDE });
    if (!d) throw ApiError.notFound('Dispute not found', 'DISPUTE_NOT_FOUND');
    return d;
  }

  async assign(ctx: ActionContext, id: string, adminId?: string, reason?: string) {
    const d = await this.getOrThrow(id);
    if (FINAL_DISPUTE_STATUSES.includes(d.status)) throw ApiError.unprocessable('This dispute is closed', 'DISPUTE_CLOSED');
    const assignee = adminId ?? ctx.actor.id;
    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.dispute.update({
        where: { id },
        data: { assignedToId: assignee, assignedAt: new Date(), status: d.status === DisputeStatus.ESCALATED ? DisputeStatus.ESCALATED : DisputeStatus.ASSIGNED },
        include: DISPUTE_INCLUDE,
      });
      await this.audit.record(ctx, { action: 'DISPUTE_ASSIGNED', entityType: 'dispute', entityId: id, before: { status: d.status, assignedToId: d.assignedToId }, after: { status: u.status, assignedToId: assignee }, reason }, tx);
      return u;
    });
    return this.toView(updated);
  }

  async escalate(ctx: ActionContext, id: string, reason: string) {
    const d = await this.getOrThrow(id);
    if (FINAL_DISPUTE_STATUSES.includes(d.status)) throw ApiError.unprocessable('This dispute is closed', 'DISPUTE_CLOSED');
    if (d.status === DisputeStatus.ESCALATED) throw ApiError.conflict('Dispute is already escalated', 'DISPUTE_ALREADY_ESCALATED');
    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.dispute.update({
        where: { id },
        data: { status: DisputeStatus.ESCALATED, escalatedAt: new Date(), escalatedById: ctx.actor.id },
        include: DISPUTE_INCLUDE,
      });
      await this.audit.record(ctx, { action: 'DISPUTE_ESCALATED', entityType: 'dispute', entityId: id, before: { status: d.status }, after: { status: u.status }, reason }, tx);
      return u;
    });
    return this.toView(updated);
  }

  /**
   * Resolve (design 5.12): stores the resolution and publishes admin.dispute_resolved.
   * Order, Payment and Wallet, and Trip act on the event. Escalated disputes need a Super Admin.
   */
  async resolve(ctx: ActionContext, id: string, input: { decision: string; refundSantim?: number | null; driverAdjustmentSantim?: number | null; notes?: string }) {
    const d = await this.getOrThrow(id);
    if (FINAL_DISPUTE_STATUSES.includes(d.status)) throw ApiError.conflict('Dispute is already resolved', 'DISPUTE_ALREADY_RESOLVED');
    if (d.status === DisputeStatus.ESCALATED && !isSuperAdmin(ctx.actor)) {
      throw ApiError.forbidden('Only a Super Admin can resolve an escalated dispute', 'SUPER_ADMIN_REQUIRED');
    }
    const amounts = computeResolution(input, { totalSantim: d.orderTotalSantim, driverEarningSantim: d.driverEarningSantim });
    const finalStatus = amounts.decision === 'CLOSE' ? DisputeStatus.CLOSED : DisputeStatus.RESOLVED;

    const updated = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.dispute.updateMany({
        where: { id, status: { in: OPEN_DISPUTE_STATUSES } },
        data: { status: finalStatus, resolvedAt: new Date() },
      });
      if (claimed.count === 0) throw ApiError.conflict('Dispute is already resolved', 'DISPUTE_ALREADY_RESOLVED');
      await tx.disputeResolution.create({
        data: {
          disputeId: id,
          decision: amounts.decision,
          refundSantim: amounts.refundSantim,
          driverAdjustmentSantim: amounts.driverAdjustmentSantim,
          notes: input.notes ?? null,
          resolvedById: ctx.actor.id,
        },
      });
      await this.outbox.add(tx, 'admin.dispute_resolved', buildResolvedPayload(d, amounts, ctx.actor.id), {
        aggregateId: d.orderId,
        aggregateType: 'dispute',
      });
      await this.audit.record(
        ctx,
        { action: 'DISPUTE_RESOLVED', entityType: 'dispute', entityId: id, before: { status: d.status }, after: { status: finalStatus, ...amounts }, reason: input.notes ?? null },
        tx,
      );
      return tx.dispute.findUniqueOrThrow({ where: { id }, include: DISPUTE_INCLUDE });
    });
    return this.toView(updated);
  }

  /** Old PATCH /admin/disputes/:id {status, resolutionNotes} kept as a wrapper. */
  async legacyUpdate(ctx: ActionContext, id: string, status: string, notes?: string) {
    switch (mapLegacyDisputeStatus(status)) {
      case 'assign':
        return this.assign(ctx, id, undefined, notes);
      case 'close':
        return this.resolve(ctx, id, { decision: 'CLOSE', notes });
      case 'reopen': {
        const d = await this.getOrThrow(id);
        if (FINAL_DISPUTE_STATUSES.includes(d.status)) throw ApiError.unprocessable('A resolved dispute cannot be reopened', 'DISPUTE_CLOSED');
        return this.toView(d);
      }
      default:
        throw ApiError.badRequest(`Unknown dispute status "${status}"`, undefined, 'INVALID_STATUS');
    }
  }

  async openCount(): Promise<number> {
    return this.prisma.dispute.count({ where: { status: { in: OPEN_DISPUTE_STATUSES } } });
  }

  async byOrder(orderId: string) {
    const items = await this.prisma.dispute.findMany({ where: { orderId }, orderBy: { createdAt: 'desc' }, include: { resolution: true } });
    return items.map((d) => this.toView(d as any));
  }

  toView(d: any) {
    return {
      id: d.id,
      orderId: d.orderId,
      tripId: d.tripId,
      customerId: d.customerId,
      driverId: d.driverId,
      openedById: d.openedById,
      openedByRole: d.openedByRole,
      reason: d.reasonCode,
      reasonCode: d.reasonCode,
      description: d.description,
      status: d.status,
      orderStatusAtOpen: d.orderStatusAtOpen,
      orderTotalSantim: d.orderTotalSantim,
      currency: d.currency,
      assignedToId: d.assignedToId,
      escalatedAt: d.escalatedAt,
      resolvedAt: d.resolvedAt,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
      ...(d.messages ? { messages: d.messages } : {}),
      ...(d.evidence ? { evidence: d.evidence } : {}),
      resolution: d.resolution ?? null,
    };
  }
}

export function buildResolvedPayload(
  d: { id: string; orderId: string; tripId: string | null },
  amounts: { decision: any; refundSantim: number; driverAdjustmentSantim: number },
  resolvedBy: string,
) {
  return {
    disputeId: d.id,
    orderId: d.orderId,
    decision: amounts.decision,
    refundSantim: amounts.refundSantim,
    driverAdjustmentSantim: amounts.driverAdjustmentSantim,
    tripId: d.tripId,
    resolvedBy,
  };
}

export const PARTY_ROLES = [Roles.CUSTOMER, Roles.DRIVER] as const;
