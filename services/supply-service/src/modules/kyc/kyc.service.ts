import { Inject, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { AuthUser } from '@yc/auth-kit';
import { ApiError, KycCaseType, PageParams } from '@yc/contracts';
import { Outbox } from '@yc/kafka-kit';
import { config } from '../../config';
import { PrismaService, Tx } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import { KycStorage, STORAGE } from '../../common/storage';
import { ServiceClients } from '../../common/clients';
import { EligibilityService } from '../driver/eligibility.service';
import { vehicleIsVerified } from '../driver/eligibility';
import {
  CASE_OWNER,
  OPEN_KYC_STATUSES,
  OwnerType,
  VEHICLE_CASE_TYPES,
  decisionPath,
  missingDocsForCase,
  overallDriverKyc,
} from './kyc-state.machine';
import { INSURANCE_QUEUE, InsuranceScheduler } from './insurance.queue';

export interface OpenCaseInput {
  type: KycCaseType;
  ownerType: OwnerType;
  ownerId: string;
  vehicleId?: string | null;
  /** driver_documents / agent_documents ids */
  documentIds?: string[];
  /** Raw file keys (fleet org documents) */
  fileKeys?: string[];
  notes?: string | null;
  openedBy: string;
  openedByRole: string;
  agentId?: string | null;
  taskId?: string | null;
}

export type Decision = 'APPROVED' | 'REJECTED' | 'INFO_REQUESTED';

const DEFAULT_REASONS: { code: string; label: string; appliesTo: string }[] = [
  { code: 'DOCUMENT_UNREADABLE', label: 'Document is blurry or unreadable', appliesTo: 'ANY' },
  { code: 'DOCUMENT_EXPIRED', label: 'Document has expired', appliesTo: 'ANY' },
  { code: 'NAME_MISMATCH', label: 'Name does not match the account', appliesTo: 'ANY' },
  { code: 'WRONG_DOCUMENT', label: 'Wrong document type uploaded', appliesTo: 'ANY' },
  { code: 'PLATE_MISMATCH', label: 'Plate number does not match the vehicle', appliesTo: 'VEHICLE' },
  { code: 'SUSPECTED_FRAUD', label: 'Document appears altered', appliesTo: 'ANY' },
  { code: 'OTHER', label: 'Other reason (see notes)', appliesTo: 'ANY' },
];

@Injectable()
export class KycService implements OnApplicationBootstrap {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: Outbox,
    private readonly eligibility: EligibilityService,
    private readonly clients: ServiceClients,
    @Inject(STORAGE) private readonly storage: KycStorage,
    @Inject(INSURANCE_QUEUE) private readonly insurance: InsuranceScheduler,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      for (const r of DEFAULT_REASONS) {
        await this.prisma.rejectionReason.upsert({ where: { code: r.code }, create: r, update: {} });
      }
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'Could not seed rejection reasons');
    }
  }

  // ---------------------------------------------------------------- open / resubmit

  /** Resolves the owner for a user-initiated POST /kyc/cases. */
  ownerFor(user: AuthUser, type: KycCaseType): { ownerType: OwnerType; ownerId: string } {
    const ownerType = CASE_OWNER[type];
    if (ownerType === 'DRIVER') {
      if (user.role !== 'DRIVER') throw ApiError.forbidden('Only drivers open driver/vehicle cases here (agents use their tasks)', 'KYC_OWNER_MISMATCH');
      return { ownerType, ownerId: user.id };
    }
    if (ownerType === 'AGENT') {
      if (user.role !== 'AGENT') throw ApiError.forbidden('Only agents open AGENT_IDENTITY cases', 'KYC_OWNER_MISMATCH');
      return { ownerType, ownerId: user.id };
    }
    if (user.role !== 'FLEET_OWNER' || !user.orgId) throw ApiError.forbidden('Only fleet owners with an organization open FLEET_ORG cases', 'KYC_OWNER_MISMATCH');
    return { ownerType, ownerId: user.orgId };
  }

  async open(input: OpenCaseInput, db?: Tx) {
    const run = async (tx: Tx) => {
      if (VEHICLE_CASE_TYPES.includes(input.type) && !input.vehicleId) {
        throw ApiError.badRequest('vehicleId is required for vehicle cases', undefined, 'VEHICLE_REQUIRED');
      }
      const docs = await this.collectDocs(tx, input);
      const missing = missingDocsForCase(input.type, docs.map((d) => d.type));
      if (missing.length) {
        throw ApiError.unprocessable(`Case ${input.type} needs documents: ${missing.join(', ')}`, 'KYC_DOCUMENTS_MISSING', { missing });
      }

      const existing = await tx.kycCase.findFirst({
        where: { ownerId: input.ownerId, type: input.type, vehicleId: input.vehicleId ?? null, status: { in: OPEN_KYC_STATUSES } },
        orderBy: { createdAt: 'desc' },
      });
      let kycCase;
      if (existing && existing.status === 'INFO_REQUESTED') {
        // Owner answers an info request: same case goes back to SUBMITTED with the new files.
        await tx.kycDocument.deleteMany({ where: { caseId: existing.id } });
        kycCase = await tx.kycCase.update({
          where: { id: existing.id },
          data: { status: 'SUBMITTED', submittedAt: new Date(), notes: input.notes ?? existing.notes, taskId: input.taskId ?? existing.taskId },
        });
        await tx.kycReview.create({ data: { caseId: existing.id, actorId: input.openedBy, action: 'RESUBMIT', fromStatus: 'INFO_REQUESTED', toStatus: 'SUBMITTED', notes: input.notes ?? null } });
      } else if (existing) {
        if (input.taskId && existing.taskId === input.taskId) {
          kycCase = existing; // idempotent task resubmit while still open
          return { kycCase, created: false };
        }
        throw ApiError.conflict(`An open ${input.type} case already exists`, 'KYC_CASE_OPEN', { caseId: existing.id });
      } else {
        const lastRejected = await tx.kycCase.findFirst({
          where: { ownerId: input.ownerId, type: input.type, vehicleId: input.vehicleId ?? null, status: 'REJECTED' },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        });
        kycCase = await tx.kycCase.create({
          data: {
            type: input.type,
            ownerType: input.ownerType,
            ownerId: input.ownerId,
            vehicleId: input.vehicleId ?? null,
            openedBy: input.openedBy,
            openedByRole: input.openedByRole,
            agentId: input.agentId ?? null,
            taskId: input.taskId ?? null,
            notes: input.notes ?? null,
            resubmissionOf: lastRejected?.id ?? null,
          },
        });
      }
      await tx.kycDocument.createMany({
        data: docs.map((d) => ({ caseId: kycCase.id, documentId: d.documentId, type: d.type, side: d.side, fileKey: d.fileKey })),
      });
      // Documents enter review.
      const docIds = docs.map((d) => d.documentId).filter((x): x is string => !!x);
      if (input.ownerType === 'DRIVER' && docIds.length) {
        await tx.driverDocument.updateMany({ where: { id: { in: docIds } }, data: { status: 'PENDING', rejectionReason: null } });
      }
      await this.outbox.add(tx, 'supply.kyc_submitted', { caseId: kycCase.id, type: input.type, ownerId: input.ownerId }, { aggregateId: kycCase.id, aggregateType: 'kyc_case' });
      if (input.ownerType === 'DRIVER') await this.refreshDriverKyc(tx, input.ownerId);
      return { kycCase, created: true };
    };
    const { kycCase } = db ? await run(db) : await this.prisma.$transaction(run);
    return kycCase;
  }

  private async collectDocs(tx: Tx, input: OpenCaseInput) {
    const out: { documentId: string | null; type: string; side: string; fileKey: string }[] = [];
    const ids = input.documentIds ?? [];
    if (input.ownerType === 'DRIVER' && ids.length) {
      const rows = await tx.driverDocument.findMany({ where: { id: { in: ids } } });
      if (rows.length !== ids.length) throw ApiError.badRequest('Unknown document id', undefined, 'DOCUMENT_NOT_FOUND');
      for (const r of rows) {
        if (r.driverId !== input.ownerId) throw ApiError.forbidden('Document belongs to another driver', 'FILE_NOT_OWNED');
        if (r.vehicleId && input.vehicleId && r.vehicleId !== input.vehicleId) {
          throw ApiError.badRequest('Document belongs to another vehicle', undefined, 'VEHICLE_MISMATCH');
        }
        out.push({ documentId: r.id, type: r.type, side: r.side, fileKey: r.fileKey });
      }
    } else if (input.ownerType === 'AGENT' && ids.length) {
      const rows = await tx.agentDocument.findMany({ where: { id: { in: ids }, agentId: input.ownerId } });
      if (rows.length !== ids.length) throw ApiError.badRequest('Unknown document id', undefined, 'DOCUMENT_NOT_FOUND');
      for (const r of rows) out.push({ documentId: r.id, type: r.type, side: r.side, fileKey: r.fileKey });
    }
    for (const key of input.fileKeys ?? []) out.push({ documentId: null, type: 'OTHER', side: 'SINGLE', fileKey: key });
    if (!out.length) throw ApiError.badRequest('A KYC case needs at least one document', undefined, 'KYC_DOCUMENTS_MISSING');
    return out;
  }

  // ---------------------------------------------------------------- read

  async mine(user: AuthUser) {
    const owners = [user.id, ...(user.orgId ? [user.orgId] : [])];
    const rows = await this.prisma.kycCase.findMany({
      where: { ownerId: { in: owners } },
      include: { decisions: { orderBy: { decidedAt: 'desc' } }, documents: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((c) => this.caseView(c));
  }

  async adminList(filter: { status?: string; type?: string; olderThanHours?: number; ownerId?: string }, page: PageParams) {
    const where: any = {};
    if (filter.status) where.status = filter.status.toUpperCase();
    if (filter.type) where.type = filter.type.toUpperCase();
    if (filter.ownerId) where.ownerId = filter.ownerId;
    if (filter.olderThanHours) where.submittedAt = { lt: new Date(Date.now() - filter.olderThanHours * 3_600_000) };
    const [rows, total] = await Promise.all([
      this.prisma.kycCase.findMany({ where, include: { documents: true }, orderBy: { submittedAt: 'asc' }, skip: page.skip, take: page.take }),
      this.prisma.kycCase.count({ where }),
    ]);
    const drivers = await this.prisma.driver.findMany({ where: { id: { in: rows.map((r) => r.ownerId) } }, select: { id: true, fullName: true } });
    const names = new Map(drivers.map((d) => [d.id, d.fullName]));
    return { items: rows.map((r) => ({ ...this.caseView(r), ownerName: names.get(r.ownerId) ?? null, ageHours: Math.round((Date.now() - r.submittedAt.getTime()) / 3_600_000) })), total };
  }

  /** Opening a case in the admin queue moves SUBMITTED -> UNDER_REVIEW. Files come back as short-lived signed URLs. */
  async adminGet(id: string, adminId: string) {
    let c = await this.prisma.kycCase.findUnique({ where: { id }, include: { documents: true, reviews: { orderBy: { createdAt: 'asc' } }, decisions: { orderBy: { decidedAt: 'asc' } } } });
    if (!c) throw ApiError.notFound('KYC case not found', 'KYC_CASE_NOT_FOUND');
    if (c.status === 'SUBMITTED') {
      await this.prisma.$transaction(async (tx) => {
        const moved = await tx.kycCase.updateMany({ where: { id, status: 'SUBMITTED' }, data: { status: 'UNDER_REVIEW', reviewStartedAt: new Date(), reviewerId: adminId } });
        if (moved.count) {
          await tx.kycReview.create({ data: { caseId: id, actorId: adminId, action: 'START_REVIEW', fromStatus: 'SUBMITTED', toStatus: 'UNDER_REVIEW' } });
          if (c!.ownerType === 'DRIVER') await this.refreshDriverKyc(tx, c!.ownerId);
        }
      });
      c = (await this.prisma.kycCase.findUnique({ where: { id }, include: { documents: true, reviews: { orderBy: { createdAt: 'asc' } }, decisions: { orderBy: { decidedAt: 'asc' } } } }))!;
    }
    const files = await Promise.all(c.documents.map(async (d) => ({ id: d.id, documentId: d.documentId, type: d.type, side: d.side, url: await this.storage.downloadUrl(d.fileKey), expiresInSeconds: config.KYC_URL_TTL_SECONDS })));
    const owner =
      c.ownerType === 'DRIVER'
        ? await this.prisma.driver.findUnique({ where: { id: c.ownerId }, select: { id: true, fullName: true, nationalIdNumber: true, licenseNumber: true, approvalStatus: true } })
        : c.ownerType === 'AGENT'
          ? await this.prisma.agent.findUnique({ where: { id: c.ownerId }, select: { id: true, fullName: true, status: true } })
          : { id: c.ownerId };
    const vehicle = c.vehicleId ? await this.prisma.vehicle.findUnique({ where: { id: c.vehicleId } }) : null;
    return { ...this.caseView(c), files, owner, vehicle, reviews: c.reviews, decisions: c.decisions };
  }

  async rejectionReasons() {
    return this.prisma.rejectionReason.findMany({ where: { active: true }, orderBy: { code: 'asc' } });
  }

  caseView(c: any) {
    return {
      id: c.id,
      type: c.type,
      ownerType: c.ownerType,
      ownerId: c.ownerId,
      vehicleId: c.vehicleId,
      status: c.status,
      agentId: c.agentId,
      taskId: c.taskId,
      resubmissionOf: c.resubmissionOf,
      notes: c.notes,
      documents: (c.documents ?? []).map((d: any) => ({ id: d.id, documentId: d.documentId, type: d.type, side: d.side })),
      lastDecision: c.decisions?.[0] ? { decision: c.decisions[0].decision, reasonCode: c.decisions[0].reasonCode, notes: c.decisions[0].notes, decidedAt: c.decisions[0].decidedAt } : null,
      submittedAt: c.submittedAt,
      decidedAt: c.decidedAt,
      createdAt: c.createdAt,
    };
  }

  // ---------------------------------------------------------------- decisions

  async decide(caseId: string, adminId: string, decision: Decision, opts: { reasonCode?: string; notes?: string; expiresAt?: Date | null }) {
    if (decision !== 'APPROVED' && !opts.reasonCode && !opts.notes) {
      throw ApiError.badRequest('A reason code or notes is required', undefined, 'REASON_REQUIRED');
    }
    if (opts.reasonCode) {
      const r = await this.prisma.rejectionReason.findUnique({ where: { code: opts.reasonCode } });
      if (!r) throw ApiError.badRequest(`Unknown reason code ${opts.reasonCode}`, undefined, 'UNKNOWN_REASON');
    }
    let reminder: { vehicleId: string; driverId: string; expiresAt: string } | null = null;
    let commissionCreated = false;

    const result = await this.prisma.$transaction(async (tx) => {
      const c = await tx.kycCase.findUnique({ where: { id: caseId }, include: { documents: true } });
      if (!c) throw ApiError.notFound('KYC case not found', 'KYC_CASE_NOT_FOUND');
      const path = decisionPath(c.status, decision); // throws 409 on final cases: decisions are never overwritten
      let from = c.status;
      for (const to of path) {
        const moved = await tx.kycCase.updateMany({
          where: { id: caseId, status: from },
          data: { status: to, ...(to === 'UNDER_REVIEW' ? { reviewStartedAt: new Date(), reviewerId: adminId } : { decidedAt: new Date(), reviewerId: adminId }) },
        });
        if (moved.count === 0) throw ApiError.conflict('KYC case was changed by someone else', 'KYC_CASE_CHANGED');
        await tx.kycReview.create({ data: { caseId, actorId: adminId, action: to === 'UNDER_REVIEW' ? 'START_REVIEW' : 'DECISION', fromStatus: from, toStatus: to, notes: opts.notes ?? null } });
        from = to;
      }
      await tx.kycDecision.create({ data: { caseId, decision, reasonCode: opts.reasonCode ?? null, notes: opts.notes ?? null, decidedBy: adminId } });

      const docIds = c.documents.map((d) => d.documentId).filter((x): x is string => !!x);
      if (decision === 'APPROVED') {
        reminder = await this.applyApproval(tx, c, docIds, adminId, opts.expiresAt ?? null);
        await this.outbox.add(
          tx,
          'supply.kyc_approved',
          { caseId, type: c.type, ownerId: c.ownerId, decidedBy: adminId, agentId: c.agentId },
          { aggregateId: caseId, aggregateType: 'kyc_case' },
        );
        if (c.taskId) commissionCreated = await this.maybeCompleteTask(tx, c.taskId);
      } else if (decision === 'REJECTED') {
        await this.applyRejection(tx, c, docIds, opts.reasonCode ?? 'OTHER', opts.notes);
        await this.outbox.add(tx, 'supply.kyc_rejected', { caseId, type: c.type, ownerId: c.ownerId, reasonCode: opts.reasonCode ?? 'OTHER' }, { aggregateId: caseId, aggregateType: 'kyc_case' });
      }
      if (c.ownerType === 'DRIVER') {
        await this.refreshDriverKyc(tx, c.ownerId);
        await this.eligibility.sync(c.ownerId, tx);
      }
      return tx.kycCase.findUnique({ where: { id: caseId }, include: { documents: true, decisions: { orderBy: { decidedAt: 'desc' } } } });
    });

    if (reminder) await this.insurance.scheduleReminder(reminder);
    if (decision === 'INFO_REQUESTED' && result) {
      await this.clients.notify('kyc_info_requested', result.ownerType === 'FLEET_ORG' ? result.openedBy : result.ownerId, { caseId, type: result.type, notes: opts.notes ?? null });
    }
    return { ...this.caseView(result), commissionCreated };
  }

  /** Approval effects in the SAME transaction (design 5.5: main benefit of the merge). */
  private async applyApproval(tx: Tx, c: any, docIds: string[], adminId: string, expiresAt: Date | null) {
    let reminder: { vehicleId: string; driverId: string; expiresAt: string } | null = null;
    if (c.ownerType === 'DRIVER') {
      if (docIds.length) {
        await tx.driverDocument.updateMany({ where: { id: { in: docIds } }, data: { status: 'APPROVED', rejectionReason: null } });
      }
      if (c.type === 'VEHICLE_INSURANCE' && c.vehicleId) {
        const docExpiry = expiresAt ?? (await tx.driverDocument.findFirst({ where: { id: { in: docIds }, expiresAt: { not: null } }, select: { expiresAt: true } }))?.expiresAt ?? null;
        if (docExpiry) {
          await tx.driverDocument.updateMany({ where: { id: { in: docIds } }, data: { expiresAt: docExpiry } });
          await tx.vehicle.update({ where: { id: c.vehicleId }, data: { insuranceExpiry: docExpiry } });
          await tx.driver.update({ where: { id: c.ownerId }, data: { insuranceExpiry: docExpiry } });
          reminder = { vehicleId: c.vehicleId, driverId: c.ownerId, expiresAt: docExpiry.toISOString() };
        }
      }
      if (c.vehicleId) {
        const vdocs = await tx.driverDocument.findMany({ where: { vehicleId: c.vehicleId } });
        if (vehicleIsVerified(vdocs, c.vehicleId)) {
          await tx.vehicle.update({ where: { id: c.vehicleId }, data: { verificationStatus: 'VERIFIED' } });
        }
      }
      if (c.type === 'DRIVER_IDENTITY' || c.type === 'DRIVER_LICENSE') {
        const other = c.type === 'DRIVER_IDENTITY' ? 'DRIVER_LICENSE' : 'DRIVER_IDENTITY';
        const otherApproved = await tx.kycCase.findFirst({ where: { ownerId: c.ownerId, type: other, status: 'APPROVED' }, select: { id: true } });
        if (otherApproved) {
          await tx.driver.updateMany({ where: { id: c.ownerId, approvalStatus: { not: 'SUSPENDED' } }, data: { approvalStatus: 'VERIFIED' } });
        }
      }
    } else if (c.ownerType === 'AGENT') {
      if (docIds.length) await tx.agentDocument.updateMany({ where: { id: { in: docIds } }, data: { status: 'APPROVED' } });
      await tx.agent.updateMany({ where: { id: c.ownerId, status: 'PENDING' }, data: { status: 'ACTIVE' } });
    }
    void adminId;
    return reminder;
  }

  private async applyRejection(tx: Tx, c: any, docIds: string[], reasonCode: string, notes?: string) {
    const label = (await tx.rejectionReason.findUnique({ where: { code: reasonCode } }))?.label ?? reasonCode;
    const reason = notes ? `${label}: ${notes}` : label;
    if (c.ownerType === 'DRIVER') {
      if (docIds.length) await tx.driverDocument.updateMany({ where: { id: { in: docIds } }, data: { status: 'REJECTED', rejectionReason: reason } });
      if (c.type === 'DRIVER_IDENTITY' || c.type === 'DRIVER_LICENSE') {
        await tx.driver.updateMany({ where: { id: c.ownerId, approvalStatus: { not: 'SUSPENDED' } }, data: { approvalStatus: 'REJECTED' } });
      }
      if (c.vehicleId) await tx.vehicle.update({ where: { id: c.vehicleId }, data: { verificationStatus: 'REJECTED' } });
    } else if (c.ownerType === 'AGENT' && docIds.length) {
      await tx.agentDocument.updateMany({ where: { id: { in: docIds } }, data: { status: 'REJECTED' } });
    }
    if (c.taskId) await tx.onboardingTask.updateMany({ where: { id: c.taskId, status: 'SUBMITTED' }, data: { status: 'REJECTED' } });
  }

  /**
   * "A commission row is created when a KYC case opened by the agent is approved."
   * One commission per onboarding task, once every case of the task is approved.
   */
  private async maybeCompleteTask(tx: Tx, taskId: string): Promise<boolean> {
    const task = await tx.onboardingTask.findUnique({ where: { id: taskId } });
    if (!task || !task.driverId) return false;
    const cases = await tx.kycCase.findMany({ where: { taskId }, select: { status: true, type: true, createdAt: true } });
    const latest = new Map<string, string>();
    for (const c of cases.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) latest.set(c.type, c.status);
    if (!latest.size || [...latest.values()].some((s) => s !== 'APPROVED')) return false;
    await tx.onboardingTask.update({ where: { id: taskId }, data: { status: 'APPROVED', completedAt: new Date() } });
    const exists = await tx.commission.findUnique({ where: { taskId } });
    if (exists) return false;
    const commission = await tx.commission.create({
      data: { agentId: task.agentId, driverId: task.driverId, taskId, amountSantim: config.AGENT_COMMISSION_SANTIM },
    });
    await this.outbox.add(
      tx,
      'supply.agent_commission_created',
      { commissionId: commission.id, agentId: task.agentId, agentUserId: task.agentId, driverId: task.driverId, amountSantim: commission.amountSantim },
      { aggregateId: commission.id, aggregateType: 'commission' },
    );
    return true;
  }

  async refreshDriverKyc(tx: Tx, driverId: string): Promise<void> {
    const cases = await tx.kycCase.findMany({ where: { ownerId: driverId, ownerType: 'DRIVER' }, select: { type: true, status: true, createdAt: true } });
    await tx.driver.updateMany({ where: { id: driverId }, data: { kycStatus: overallDriverKyc(cases) } });
  }
}
