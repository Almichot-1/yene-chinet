import { Injectable } from '@nestjs/common';
import { ApiError, PageParams } from '@yc/contracts';
import { Outbox } from '@yc/kafka-kit';
import { config } from '../../config';
import { PrismaService } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import { Upstreams } from '../../common/clients';

export const startOfDayUtc = (d = new Date()): Date => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

const ACTIVE_ASSIGNMENT = ['REQUESTED', 'CONFIRMED'];

/** All methods take an already-resolved orgId (see OrgContext) and filter by it. */
@Injectable()
export class FleetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: Outbox,
    private readonly upstreams: Upstreams,
  ) {}

  // ------------------------------------------------------------------ organization

  async getOrg(orgId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      include: {
        settings: true,
        _count: { select: { members: true, drivers: { where: { status: 'ACTIVE' } } as any, trucks: true } },
      },
    });
    if (!org) throw ApiError.notFound('Organization not found', 'ORG_NOT_FOUND');
    const { settings, ...rest } = org as any;
    return { ...rest, settings: settings?.settings ?? {} };
  }

  async updateOrg(orgId: string, input: { name?: string; tinNumber?: string | null; phone?: string | null; email?: string | null; addressLine?: string | null; city?: string | null; settings?: Record<string, unknown> }) {
    const { settings, ...data } = input;
    await this.prisma.$transaction(async (tx) => {
      if (Object.keys(data).length) await tx.organization.update({ where: { id: orgId }, data });
      if (settings) {
        await tx.orgSetting.upsert({ where: { orgId }, create: { orgId, settings: settings as any }, update: { settings: settings as any } });
      }
    });
    return this.getOrg(orgId);
  }

  // ------------------------------------------------------------------ members and invites

  async members(orgId: string) {
    const rows = await this.prisma.orgMember.findMany({ where: { orgId }, orderBy: { createdAt: 'asc' } });
    const accounts = await this.upstreams.listAccounts(rows.map((r) => r.userId));
    const byId = new Map(accounts.map((a: any) => [a.id, a]));
    const invites = await this.prisma.orgInvite.findMany({ where: { orgId, status: 'PENDING' }, orderBy: { createdAt: 'desc' } });
    return {
      members: rows.map((m) => ({
        id: m.id,
        userId: m.userId,
        memberRole: m.memberRole,
        createdAt: m.createdAt,
        fullName: byId.get(m.userId)?.fullName ?? null,
        phone: byId.get(m.userId)?.phone ?? null,
        email: byId.get(m.userId)?.email ?? null,
      })),
      pendingInvites: invites,
    };
  }

  async invite(orgId: string, invitedBy: string, input: { phone?: string; email?: string; memberRole: string }) {
    if (!input.phone && !input.email) throw ApiError.badRequest('phone or email is required');
    const invite = await this.prisma.orgInvite.create({
      data: {
        orgId,
        phone: input.phone ?? null,
        email: input.email?.toLowerCase() ?? null,
        memberRole: input.memberRole,
        invitedBy,
        expiresAt: new Date(Date.now() + config.INVITE_TTL_DAYS * 86_400_000),
      },
    });
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } });
    await this.upstreams.notify({
      templateKey: 'org_invite',
      to: { phone: input.phone, email: input.email },
      channels: [input.phone ? 'sms' : 'email'],
      data: { orgName: org?.name ?? 'a fleet', inviteId: invite.id },
    });
    return invite;
  }

  /** The invited user accepts (their phone or email must match the invite). */
  async acceptInvite(inviteId: string, user: { id: string }) {
    const invite = await this.prisma.orgInvite.findUnique({ where: { id: inviteId } });
    if (!invite || invite.status !== 'PENDING') throw ApiError.notFound('Invite not found', 'INVITE_NOT_FOUND');
    if (invite.expiresAt < new Date()) {
      await this.prisma.orgInvite.update({ where: { id: inviteId }, data: { status: 'EXPIRED' } });
      throw ApiError.gone('Invite has expired', 'INVITE_EXPIRED');
    }
    const account = await this.upstreams.getAccount(user.id);
    if (!account) throw ApiError.unavailable('Cannot verify your account right now', 'DEPENDENCY_UNAVAILABLE');
    const normalize = (p?: string | null) => (p ? p.replace(/\D/g, '').slice(-9) : '');
    const phoneMatch = invite.phone && normalize(invite.phone) === normalize(account.phone);
    const emailMatch = invite.email && account.email && invite.email === String(account.email).toLowerCase();
    if (!phoneMatch && !emailMatch) throw ApiError.forbidden('This invite was sent to someone else', 'INVITE_NOT_YOURS');
    await this.prisma.$transaction(async (tx) => {
      await tx.orgMember.upsert({
        where: { orgId_userId: { orgId: invite.orgId, userId: user.id } },
        create: { orgId: invite.orgId, userId: user.id, memberRole: invite.memberRole },
        update: { memberRole: invite.memberRole },
      });
      await tx.orgInvite.update({ where: { id: inviteId }, data: { status: 'ACCEPTED', acceptedBy: user.id } });
    });
    await this.upstreams.setAccountOrg(user.id, invite.orgId);
    return { orgId: invite.orgId, memberRole: invite.memberRole };
  }

  // ------------------------------------------------------------------ drivers

  async drivers(orgId: string) {
    const rows = await this.prisma.orgDriver.findMany({ where: { orgId, status: 'ACTIVE' }, orderBy: { attachedAt: 'desc' } });
    const details = await Promise.all(rows.map((r) => this.upstreams.getDriver(r.driverId)));
    return rows.map((r, i) => ({
      id: r.id,
      driverId: r.driverId,
      attachedAt: r.attachedAt,
      online: details[i]?.online ?? r.online,
      lastSeenAt: r.lastSeenAt,
      driver: details[i] ?? null,
    }));
  }

  /** Attach a driver (by id or phone) to the org; publishes fleet.driver_attached. */
  async attachDriver(orgId: string, input: { driverId?: string; phone?: string }) {
    let driverId = input.driverId;
    if (!driverId && input.phone) {
      const account = await this.upstreams.lookupUserByPhone(input.phone);
      if (!account || account.role !== 'DRIVER') throw ApiError.notFound('No driver account with this phone', 'DRIVER_NOT_FOUND');
      driverId = account.id;
    }
    if (!driverId) throw ApiError.badRequest('driverId or phone is required');
    const other = await this.prisma.orgDriver.findFirst({ where: { driverId, status: 'ACTIVE', NOT: { orgId } } });
    if (other) throw ApiError.conflict('Driver already belongs to another fleet', 'DRIVER_IN_OTHER_ORG');
    const row = await this.prisma.$transaction(async (tx) => {
      const r = await tx.orgDriver.upsert({
        where: { orgId_driverId: { orgId, driverId: driverId! } },
        create: { orgId, driverId: driverId! },
        update: { status: 'ACTIVE' },
      });
      await this.outbox.add(tx, 'fleet.driver_attached', { orgId, driverId: driverId! }, { aggregateId: orgId, aggregateType: 'organization' });
      return r;
    });
    return row;
  }

  async detachDriver(orgId: string, driverId: string) {
    const r = await this.prisma.orgDriver.updateMany({ where: { orgId, driverId, status: 'ACTIVE' }, data: { status: 'REMOVED' } });
    if (r.count === 0) throw ApiError.notFound('Driver not found in your fleet', 'DRIVER_NOT_FOUND');
  }

  // ------------------------------------------------------------------ trucks

  trucks(orgId: string) {
    return this.prisma.orgTruck.findMany({ where: { orgId }, orderBy: { createdAt: 'desc' } });
  }

  async addTruck(orgId: string, input: { plateNumber: string; vehicleType: string; vehicleCategoryCode?: string | null; capacityKg: number; capacityM3?: number | null; brand?: string | null; model?: string | null; year?: number | null; assignedDriverId?: string | null }) {
    if (input.assignedDriverId) await this.assertOrgDriver(orgId, input.assignedDriverId);
    const plate = input.plateNumber.trim().toUpperCase();
    const exists = await this.prisma.orgTruck.findUnique({ where: { plateNumber: plate } });
    if (exists) throw ApiError.conflict('A truck with this plate number already exists', 'PLATE_TAKEN');
    // KYC: trucks are verified through Supply KYC (VEHICLE_REGISTRATION / VEHICLE_INSURANCE).
    // Supply has no internal endpoint for org trucks yet, so the truck starts PENDING (gap documented).
    return this.prisma.orgTruck.create({ data: { ...input, plateNumber: plate, orgId, kycStatus: 'PENDING' } });
  }

  async updateTruck(orgId: string, id: string, input: Record<string, unknown>) {
    const truck = await this.prisma.orgTruck.findFirst({ where: { id, orgId } });
    if (!truck) throw ApiError.notFound('Truck not found', 'TRUCK_NOT_FOUND');
    if (typeof input.assignedDriverId === 'string') await this.assertOrgDriver(orgId, input.assignedDriverId);
    return this.prisma.orgTruck.update({ where: { id }, data: input as any });
  }

  private async assertOrgDriver(orgId: string, driverId: string) {
    const d = await this.prisma.orgDriver.findUnique({ where: { orgId_driverId: { orgId, driverId } } });
    if (!d || d.status !== 'ACTIVE') throw ApiError.forbidden('Driver not in your fleet', 'DRIVER_NOT_IN_ORG');
  }

  // ------------------------------------------------------------------ assignments (old fleet claim/assign)

  /**
   * Assign an order to an org driver and truck (design 5.6). Calls Order
   * POST /internal/orders/:id/assign; if the order is SEARCHING, Order offers it
   * to that driver first.
   */
  async assign(orgId: string, actorId: string, input: { orderId: string; driverId: string; truckId: string }) {
    await this.assertOrgDriver(orgId, input.driverId);
    const truck = await this.prisma.orgTruck.findFirst({ where: { id: input.truckId, orgId } });
    if (!truck) throw ApiError.forbidden('Truck not in your fleet', 'TRUCK_NOT_IN_ORG');
    if (truck.status !== 'ACTIVE') throw ApiError.unprocessable('Truck is not active', 'TRUCK_NOT_ACTIVE');
    const open = await this.prisma.shipmentAssignment.findFirst({ where: { orgId, orderId: input.orderId, status: { in: ACTIVE_ASSIGNMENT } } });
    if (open) throw ApiError.conflict('This order already has an assignment from your fleet', 'ASSIGNMENT_EXISTS');

    const assignment = await this.prisma.shipmentAssignment.create({
      data: { orgId, orderId: input.orderId, driverId: input.driverId, truckId: input.truckId, assignedBy: actorId },
    });
    let upstream: any;
    try {
      upstream = await this.upstreams.assignOrder(input.orderId, { driverId: input.driverId, truckId: input.truckId, orgId });
    } catch (err: any) {
      await this.prisma.shipmentAssignment.update({ where: { id: assignment.id }, data: { status: 'FAILED', failureReason: String(err?.message ?? err).slice(0, 300) } });
      throw err;
    }
    await this.prisma.$transaction(async (tx) => {
      await this.outbox.add(
        tx,
        'fleet.assignment_created',
        { assignmentId: assignment.id, orderId: input.orderId, driverId: input.driverId, truckId: input.truckId, orgId },
        { aggregateId: input.orderId, aggregateType: 'order' },
      );
    });
    return { ...assignment, order: upstream ?? null };
  }

  async assignments(orgId: string, page: PageParams, status?: string) {
    const where = { orgId, ...(status ? { status } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.shipmentAssignment.findMany({ where, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.shipmentAssignment.count({ where }),
    ]);
    return { items, total };
  }

  // ------------------------------------------------------------------ overview and analytics

  async overview(orgId: string) {
    const drivers = await this.prisma.orgDriver.findMany({ where: { orgId, status: 'ACTIVE' }, select: { driverId: true, online: true } });
    const ids = new Set(drivers.map((d) => d.driverId));
    const [online, activeTrips, today, trucks] = await Promise.all([
      this.upstreams.onlineDrivers(),
      this.upstreams.activeTrips(),
      this.prisma.orgKpiDaily.findUnique({ where: { orgId_day: { orgId, day: startOfDayUtc() } } }),
      this.prisma.orgTruck.groupBy({ by: ['status'], where: { orgId }, _count: { _all: true } }),
    ]);
    const map = (Array.isArray(online) ? online : []).filter((d: any) => ids.has(d.driverId));
    const trips = (Array.isArray(activeTrips) ? activeTrips : []).filter((t: any) => ids.has(t.driverId));
    return {
      map,
      activeTrips: trips,
      today: {
        assignedOrders: today?.assignedOrders ?? 0,
        deliveredTrips: today?.deliveredTrips ?? 0,
        revenueSantim: today?.revenueSantim ?? 0,
        currency: 'ETB',
        onlineDrivers: map.length || drivers.filter((d) => d.online).length,
        totalDrivers: drivers.length,
        activeTrips: trips.length,
      },
      trucks: Object.fromEntries(trucks.map((t) => [t.status, t._count._all])),
    };
  }

  async analytics(orgId: string, from?: Date, to?: Date) {
    const end = to ?? new Date();
    const start = from ?? new Date(end.getTime() - 29 * 86_400_000);
    const rows = await this.prisma.orgKpiDaily.findMany({
      where: { orgId, day: { gte: startOfDayUtc(start), lte: startOfDayUtc(end) } },
      orderBy: { day: 'asc' },
    });
    const totals = rows.reduce(
      (acc, r) => ({
        assignedOrders: acc.assignedOrders + r.assignedOrders,
        deliveredTrips: acc.deliveredTrips + r.deliveredTrips,
        revenueSantim: acc.revenueSantim + r.revenueSantim,
      }),
      { assignedOrders: 0, deliveredTrips: 0, revenueSantim: 0 },
    );
    const topRoutes = await this.prisma.shipmentAssignment.groupBy({
      by: ['driverId'],
      where: { orgId, status: 'CONFIRMED', createdAt: { gte: start, lte: end } },
      _count: { _all: true },
      orderBy: { _count: { driverId: 'desc' } },
      take: 10,
    });
    return {
      range: { from: startOfDayUtc(start).toISOString(), to: startOfDayUtc(end).toISOString() },
      totals: { ...totals, currency: 'ETB' },
      utilization: rows.map((r) => ({ day: r.day.toISOString().slice(0, 10), activeDrivers: r.activeDrivers, onlineDrivers: r.onlineDrivers, trucks: r.trucks })),
      revenue: rows.map((r) => ({ day: r.day.toISOString().slice(0, 10), revenueSantim: r.revenueSantim, deliveredTrips: r.deliveredTrips })),
      driverUsage: topRoutes.map((t) => ({ driverId: t.driverId, assignments: t._count._all })),
    };
  }

  // ------------------------------------------------------------------ KPI counters (event driven)

  async orgIdsForDriver(driverId: string): Promise<string[]> {
    const rows = await this.prisma.orgDriver.findMany({ where: { driverId, status: 'ACTIVE' }, select: { orgId: true } });
    return rows.map((r) => r.orgId);
  }

  async bumpKpi(orgId: string, field: 'assignedOrders' | 'deliveredTrips' | 'revenueSantim', by: number, at = new Date()) {
    if (!Number.isSafeInteger(by)) return;
    const day = startOfDayUtc(at);
    await this.prisma.orgKpiDaily.upsert({
      where: { orgId_day: { orgId, day } },
      create: { orgId, day, [field]: by },
      update: { [field]: { increment: by } },
    });
  }

  /** Daily job: refresh driver/truck counts for today's row in every org. */
  async snapshotAll(): Promise<number> {
    const orgs = await this.prisma.organization.findMany({ select: { id: true } });
    const day = startOfDayUtc();
    for (const { id } of orgs) {
      const [activeDrivers, onlineDrivers, trucks] = await Promise.all([
        this.prisma.orgDriver.count({ where: { orgId: id, status: 'ACTIVE' } }),
        this.prisma.orgDriver.count({ where: { orgId: id, status: 'ACTIVE', online: true } }),
        this.prisma.orgTruck.count({ where: { orgId: id, status: 'ACTIVE' } }),
      ]);
      await this.prisma.orgKpiDaily.upsert({
        where: { orgId_day: { orgId: id, day } },
        create: { orgId: id, day, activeDrivers, onlineDrivers, trucks },
        update: { activeDrivers, onlineDrivers, trucks },
      });
    }
    logger.info({ orgs: orgs.length }, 'Org KPI snapshot done');
    return orgs.length;
  }

  // ------------------------------------------------------------------ admin

  async adminList(filter: { search?: string; status?: string }, page: PageParams) {
    const where: any = {};
    if (filter.status) where.status = filter.status.toUpperCase();
    if (filter.search) where.name = { contains: filter.search, mode: 'insensitive' };
    const [rows, total] = await Promise.all([
      this.prisma.organization.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: page.skip,
        take: page.take,
        include: { _count: { select: { drivers: true, trucks: true, members: true } } },
      }),
      this.prisma.organization.count({ where }),
    ]);
    const owners = await this.upstreams.listAccounts([...new Set(rows.map((r) => r.ownerUserId))]);
    const byId = new Map(owners.map((o: any) => [o.id, o]));
    const items = rows.map((r) => {
      const o: any = byId.get(r.ownerUserId);
      return { ...r, createdBy: o ? { id: o.id, fullName: o.fullName, email: o.email, phone: o.phone } : { id: r.ownerUserId } };
    });
    return { items, total };
  }

  async adminDetail(id: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id },
      include: { members: true, drivers: { where: { status: 'ACTIVE' } }, trucks: true, documents: true, settings: true },
    });
    if (!org) throw ApiError.notFound('Organization not found', 'ORG_NOT_FOUND');
    const owner = await this.upstreams.getAccount(org.ownerUserId);
    return { ...org, createdBy: owner ? { id: owner.id, fullName: owner.fullName, email: owner.email, phone: owner.phone } : { id: org.ownerUserId } };
  }

  /** POST /admin/orgs/:id/verify — approve (default) or reject; approve publishes fleet.org_verified. */
  async verify(id: string, adminId: string, input: { approve: boolean; reason?: string }) {
    const org = await this.prisma.organization.findUnique({ where: { id } });
    if (!org) throw ApiError.notFound('Organization not found', 'ORG_NOT_FOUND');
    if (input.approve && org.status === 'VERIFIED') return org;
    if (!input.approve && !input.reason) throw ApiError.badRequest('reason is required to reject', undefined, 'REASON_REQUIRED');
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.organization.update({
        where: { id },
        data: input.approve
          ? { status: 'VERIFIED', verifiedAt: new Date(), verifiedBy: adminId, statusNote: input.reason ?? null }
          : { status: 'REJECTED', statusNote: input.reason ?? null },
      });
      if (input.approve) {
        await this.outbox.add(tx, 'fleet.org_verified', { orgId: id, verifiedBy: adminId }, { aggregateId: id, aggregateType: 'organization' });
      }
      return updated;
    });
  }
}
