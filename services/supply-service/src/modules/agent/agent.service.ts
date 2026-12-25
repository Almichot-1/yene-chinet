import { Inject, Injectable } from '@nestjs/common';
import { ApiError, KycCaseType, PageParams } from '@yc/contracts';
import { PrismaService } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import { ServiceClients } from '../../common/clients';
import { KycStorage, STORAGE } from '../../common/storage';
import { DocumentsService } from '../driver/documents.service';
import { DriverService, VehicleInput, vehicleView } from '../driver/driver.service';
import { KycService } from '../kyc/kyc.service';
import { assertTaskComplete, assertTaskTransition } from './task-rules';

const TASK_CASES: { type: KycCaseType; docTypes: string[]; vehicle: boolean }[] = [
  { type: 'DRIVER_IDENTITY', docTypes: ['NATIONAL_ID'], vehicle: false },
  { type: 'DRIVER_LICENSE', docTypes: ['DRIVER_LICENSE'], vehicle: false },
  { type: 'VEHICLE_REGISTRATION', docTypes: ['VEHICLE_REGISTRATION', 'VEHICLE_OWNERSHIP'], vehicle: true },
  { type: 'VEHICLE_INSURANCE', docTypes: ['VEHICLE_INSURANCE'], vehicle: true },
];

/** Module agent (design 4.3, 5.5): agent profile, territory, onboarding tasks, field visits, commissions. */
@Injectable()
export class AgentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clients: ServiceClients,
    private readonly drivers: DriverService,
    private readonly documents: DocumentsService,
    private readonly kyc: KycService,
    @Inject(STORAGE) private readonly storage: KycStorage,
  ) {}

  async ensureAgent(agentId: string, fullName?: string) {
    const a = await this.prisma.agent.findUnique({ where: { id: agentId } });
    if (a) return a;
    let name = fullName;
    if (name === undefined) {
      try {
        name = (await this.clients.getUser(agentId)).fullName;
      } catch {
        name = '';
      }
    }
    return this.prisma.agent.upsert({ where: { id: agentId }, create: { id: agentId, fullName: name ?? '' }, update: {} });
  }

  private async activeAgent(agentId: string) {
    const a = await this.ensureAgent(agentId);
    if (a.status !== 'ACTIVE') throw ApiError.forbidden(`Agent account is ${a.status}`, 'AGENT_NOT_ACTIVE');
    return a;
  }

  async profile(agentId: string) {
    await this.ensureAgent(agentId);
    const a = await this.prisma.agent.findUnique({ where: { id: agentId }, include: { territories: { where: { active: true } }, documents: true } });
    const [openTasks, approvedTasks, commissionSum] = await Promise.all([
      this.prisma.onboardingTask.count({ where: { agentId, status: { in: ['ASSIGNED', 'ACCEPTED', 'VISITED', 'SUBMITTED'] } } }),
      this.prisma.onboardingTask.count({ where: { agentId, status: 'APPROVED' } }),
      this.prisma.commission.aggregate({ where: { agentId, status: 'CREATED' }, _sum: { amountSantim: true } }),
    ]);
    return {
      agentId: a!.id,
      fullName: a!.fullName,
      status: a!.status,
      online: a!.online,
      onlineAt: a!.onlineAt,
      ratingAvg: a!.ratingAvg,
      ratingCount: a!.ratingCount,
      territories: a!.territories,
      documents: a!.documents.map((d) => ({ id: d.id, type: d.type, side: d.side, status: d.status })),
      stats: { openTasks, approvedTasks, commissionTotalSantim: commissionSum._sum.amountSantim ?? 0, currency: 'ETB' },
    };
  }

  async goOnline(agentId: string, pos: { lat?: number; lng?: number }) {
    await this.activeAgent(agentId);
    await this.prisma.agent.update({ where: { id: agentId }, data: { online: true, onlineAt: new Date(), lastLat: pos.lat ?? null, lastLng: pos.lng ?? null } });
    return this.profile(agentId);
  }

  async goOffline(agentId: string) {
    await this.ensureAgent(agentId);
    await this.prisma.agent.update({ where: { id: agentId }, data: { online: false } });
    return { online: false };
  }

  // ---------------------------------------------------------------- tasks

  private async taskFor(agentId: string, taskId: string) {
    const t = await this.prisma.onboardingTask.findUnique({ where: { id: taskId }, include: { visits: { orderBy: { visitedAt: 'desc' } } } });
    if (!t || t.agentId !== agentId) throw ApiError.notFound('Task not found', 'TASK_NOT_FOUND');
    return t;
  }

  async tasks(agentId: string, status?: string) {
    await this.ensureAgent(agentId);
    const rows = await this.prisma.onboardingTask.findMany({
      where: { agentId, ...(status ? { status: status.toUpperCase() } : {}) },
      include: { visits: { orderBy: { visitedAt: 'desc' }, take: 5 } },
      orderBy: { createdAt: 'desc' },
    });
    const caseRows = await this.prisma.kycCase.findMany({ where: { taskId: { in: rows.map((r) => r.id) } }, select: { id: true, taskId: true, type: true, status: true } });
    return rows.map((t) => ({ ...t, kycCases: caseRows.filter((c) => c.taskId === t.id) }));
  }

  /** Agent registers a driver on site: creates the driver account in Identity when missing (design 5.5 rule). */
  async createTask(agentId: string, input: { driverFullName: string; driverPhone: string; notes?: string }) {
    await this.activeAgent(agentId);
    const driverId = await this.createOrFindDriverAccount(input.driverFullName, input.driverPhone, agentId);
    await this.drivers.ensureDriver(driverId, { fullName: input.driverFullName, agentId });
    return this.prisma.onboardingTask.create({
      data: { agentId, driverId, driverName: input.driverFullName, status: 'ACCEPTED', acceptedAt: new Date(), notes: input.notes ?? null, createdBy: agentId },
    });
  }

  async adminCreateTask(agentId: string, input: { driverId?: string; driverFullName?: string; driverPhone?: string; notes?: string }, adminId: string) {
    const agent = await this.prisma.agent.findUnique({ where: { id: agentId } });
    if (!agent) throw ApiError.notFound('Agent not found', 'AGENT_NOT_FOUND');
    let driverId = input.driverId;
    if (!driverId) driverId = await this.createOrFindDriverAccount(input.driverFullName!, input.driverPhone!, adminId);
    const driver = await this.drivers.ensureDriver(driverId, { fullName: input.driverFullName, agentId });
    return this.prisma.onboardingTask.create({
      data: { agentId, driverId, driverName: driver.fullName || input.driverFullName || null, status: 'ASSIGNED', notes: input.notes ?? null, createdBy: adminId },
    });
  }

  private async createOrFindDriverAccount(fullName: string, phone: string, createdBy: string): Promise<string> {
    const res = await this.clients.createAccount({ fullName, phone, role: 'DRIVER', createdBy });
    if (res.user.role !== 'DRIVER') {
      throw ApiError.conflict('This phone number belongs to a non-driver account', 'PHONE_NOT_DRIVER');
    }
    return res.user.id;
  }

  async accept(agentId: string, taskId: string) {
    await this.activeAgent(agentId);
    const t = await this.taskFor(agentId, taskId);
    if (t.status === 'ACCEPTED') return t;
    assertTaskTransition(t.status, 'ACCEPTED');
    return this.prisma.onboardingTask.update({ where: { id: taskId }, data: { status: 'ACCEPTED', acceptedAt: new Date() } });
  }

  async visit(agentId: string, taskId: string, input: { lat: number; lng: number; notes?: string; visitedAt?: Date }) {
    await this.activeAgent(agentId);
    const t = await this.taskFor(agentId, taskId);
    assertTaskTransition(t.status, 'VISITED');
    return this.prisma.$transaction(async (tx) => {
      const visit = await tx.fieldVisit.create({ data: { taskId, agentId, lat: input.lat, lng: input.lng, notes: input.notes ?? null, visitedAt: input.visitedAt ?? new Date() } });
      await tx.onboardingTask.update({ where: { id: taskId }, data: { status: 'VISITED' } });
      return visit;
    });
  }

  async uploadUrl(agentId: string, taskId: string, body: { contentType: string; sizeBytes: number }) {
    await this.activeAgent(agentId);
    await this.taskFor(agentId, taskId);
    return this.storage.presignUpload({ kind: 'document', prefix: 'agent-tasks', ownerId: taskId, contentType: body.contentType, sizeBytes: body.sizeBytes });
  }

  async addVehicle(agentId: string, taskId: string, input: VehicleInput) {
    await this.activeAgent(agentId);
    const t = await this.taskFor(agentId, taskId);
    if (!t.driverId) throw ApiError.unprocessable('Task has no driver yet', 'TASK_NO_DRIVER');
    return vehicleView(await this.drivers.addVehicle(t.driverId, input));
  }

  /** Documents go to object storage through storage-kit; the task stores the file IDs. */
  async addDocument(agentId: string, taskId: string, input: { type: string; side: string; fileKey: string; vehicleId?: string | null; expiresAt?: Date }) {
    await this.activeAgent(agentId);
    const t = await this.taskFor(agentId, taskId);
    if (!t.driverId) throw ApiError.unprocessable('Task has no driver yet', 'TASK_NO_DRIVER');
    if (['SUBMITTED', 'APPROVED', 'CANCELLED'].includes(t.status) && t.status !== 'SUBMITTED') {
      throw ApiError.conflict(`Task is ${t.status}`, 'INVALID_TASK_STATE');
    }
    await this.documents.verifyKey(input.fileKey, taskId, 'agent-tasks');
    let vehicleId = input.vehicleId ?? null;
    if (!vehicleId && ['VEHICLE_REGISTRATION', 'VEHICLE_OWNERSHIP', 'VEHICLE_INSPECTION', 'VEHICLE_INSURANCE'].includes(input.type)) {
      vehicleId = (await this.prisma.driver.findUnique({ where: { id: t.driverId }, select: { activeVehicleId: true } }))?.activeVehicleId ?? null;
    }
    const doc = await this.documents.link({ driverId: t.driverId, type: input.type, side: input.side, fileKey: input.fileKey, vehicleId, expiresAt: input.expiresAt ?? null, uploadedBy: agentId });
    const fileIds = Array.isArray(t.fileIds) ? (t.fileIds as string[]) : [];
    await this.prisma.onboardingTask.update({ where: { id: taskId }, data: { fileIds: [...new Set([...fileIds, input.fileKey])] } });
    return this.documents.view(doc);
  }

  /**
   * Opens the KYC cases for the driver in this task. Cannot be submitted without:
   * driver identity document, licence, vehicle registration, and insurance (design 5.5).
   */
  async submit(agentId: string, taskId: string, body: { vehicleId?: string; notes?: string }) {
    await this.activeAgent(agentId);
    const t = await this.taskFor(agentId, taskId);
    if (!t.driverId) throw ApiError.unprocessable('Task has no driver yet', 'TASK_NO_DRIVER');
    assertTaskTransition(t.status, 'SUBMITTED');
    const driverId = t.driverId;
    const driver = await this.prisma.driver.findUnique({ where: { id: driverId }, select: { activeVehicleId: true } });
    const vehicleId = body.vehicleId ?? driver?.activeVehicleId ?? null;
    const docs = await this.prisma.driverDocument.findMany({
      where: { driverId, OR: [{ vehicleId: null }, ...(vehicleId ? [{ vehicleId }] : [])] },
    });
    const usable = docs.filter((d) => d.status !== 'REJECTED' && d.status !== 'EXPIRED');
    assertTaskComplete(usable.filter((d) => !d.vehicleId || d.vehicleId === vehicleId).map((d) => d.type));
    if (!vehicleId) throw ApiError.unprocessable('Task cannot be submitted without a vehicle', 'TASK_DOCUMENTS_MISSING');

    const opened = await this.prisma.$transaction(async (tx) => {
      const out = [];
      for (const spec of TASK_CASES) {
        const approved = await tx.kycCase.findFirst({ where: { ownerId: driverId, type: spec.type, status: 'APPROVED', vehicleId: spec.vehicle ? vehicleId : null } });
        if (approved) continue; // already verified earlier — no new case needed
        const ids = usable.filter((d) => spec.docTypes.includes(d.type) && (spec.vehicle ? d.vehicleId === vehicleId : !d.vehicleId)).map((d) => d.id);
        out.push(
          await this.kyc.open(
            { type: spec.type, ownerType: 'DRIVER', ownerId: driverId, vehicleId: spec.vehicle ? vehicleId : null, documentIds: ids, notes: body.notes ?? null, openedBy: agentId, openedByRole: 'AGENT', agentId, taskId },
            tx,
          ),
        );
      }
      await tx.onboardingTask.update({ where: { id: taskId }, data: { status: 'SUBMITTED', submittedAt: new Date() } });
      return out;
    });
    return { taskId, status: 'SUBMITTED', kycCases: opened.map((c) => this.kyc.caseView(c)) };
  }

  async commissions(agentId: string, page: PageParams) {
    await this.ensureAgent(agentId);
    const [items, total] = await Promise.all([
      this.prisma.commission.findMany({ where: { agentId }, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.commission.count({ where: { agentId } }),
    ]);
    return { items, total };
  }

  /** Commission payout request — forwarded to Payment and Wallet (it owns the wallet and the hold). */
  async withdraw(agentId: string, body: Record<string, unknown>, idempotencyKey: string) {
    await this.activeAgent(agentId);
    const method = String(body.method).toLowerCase();
    return this.clients.payment.post(`/internal/wallets/${agentId}/withdrawals`, { ...body, method, role: 'AGENT' }, { headers: { 'Idempotency-Key': idempotencyKey } });
  }

  async addOwnDocument(agentId: string, input: { type: string; side: string; fileKey: string }) {
    await this.ensureAgent(agentId);
    await this.documents.verifyKey(input.fileKey, agentId);
    const file = await this.storage.verify(input.fileKey, 'document');
    return this.prisma.agentDocument.create({ data: { agentId, type: input.type, side: input.side, fileKey: input.fileKey, contentType: file.contentType, sizeBytes: file.sizeBytes } });
  }

  // ---------------------------------------------------------------- admin

  async adminList(q: { status?: string; search?: string }, page: PageParams) {
    const where: any = {};
    if (q.status) where.status = q.status.toUpperCase();
    if (q.search) where.fullName = { contains: q.search, mode: 'insensitive' };
    const [items, total] = await Promise.all([
      this.prisma.agent.findMany({ where, include: { territories: { where: { active: true } }, _count: { select: { tasks: true, commissions: true } } }, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.agent.count({ where }),
    ]);
    return { items, total };
  }

  /** Admin creates an agent account (calls Identity, role AGENT). The agent starts PENDING until approved. */
  async adminCreate(input: { fullName: string; phone: string; email?: string | null; territory?: { name: string; city?: string; region?: string; centerLat?: number; centerLng?: number; radiusKm?: number } }, adminId: string) {
    const res = await this.clients.identity.post<{ user: { id: string; role: string; fullName: string }; created: boolean }>('/internal/users', {
      fullName: input.fullName,
      phone: input.phone,
      email: input.email ?? null,
      role: 'AGENT',
      sendStartLink: true,
      createdBy: adminId,
    });
    if (res.user.role !== 'AGENT') throw ApiError.conflict('This phone number belongs to a non-agent account', 'PHONE_NOT_AGENT');
    const agent = await this.prisma.agent.upsert({
      where: { id: res.user.id },
      create: { id: res.user.id, fullName: res.user.fullName, createdBy: adminId },
      update: {},
    });
    if (input.territory) await this.assignTerritory(agent.id, input.territory, adminId);
    return { ...(await this.profile(agent.id)), accountCreated: res.created };
  }

  async setStatus(agentId: string, status: string, adminId: string, reason?: string) {
    const a = await this.prisma.agent.findUnique({ where: { id: agentId } });
    if (!a) throw ApiError.notFound('Agent not found', 'AGENT_NOT_FOUND');
    await this.prisma.agent.update({ where: { id: agentId }, data: { status, ...(status !== 'ACTIVE' ? { online: false } : {}) } });
    logger.info({ adminId, agentId, status, reason }, 'Admin changed agent status');
    return this.profile(agentId);
  }

  async assignTerritory(agentId: string, t: { name: string; city?: string; region?: string; centerLat?: number; centerLng?: number; radiusKm?: number }, adminId: string) {
    const a = await this.prisma.agent.findUnique({ where: { id: agentId } });
    if (!a) throw ApiError.notFound('Agent not found', 'AGENT_NOT_FOUND');
    return this.prisma.agentTerritory.create({
      data: { agentId, name: t.name, city: t.city ?? 'addis-ababa', region: t.region ?? null, centerLat: t.centerLat ?? null, centerLng: t.centerLng ?? null, radiusKm: t.radiusKm ?? null, assignedBy: adminId },
    });
  }
}
