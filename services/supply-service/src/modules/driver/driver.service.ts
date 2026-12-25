import { Inject, Injectable } from '@nestjs/common';
import { ApiError, PageParams } from '@yc/contracts';
import { Outbox } from '@yc/kafka-kit';
import { config } from '../../config';
import { PrismaService, Tx } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import { ServiceClients } from '../../common/clients';
import { CATEGORY_TO_VEHICLE_TYPE } from '../../common/enums';
import { DocumentsService } from './documents.service';
import { EligibilityService } from './eligibility.service';
import { acceptanceRate, computeEligibility, vehicleFits } from './eligibility';
import { PresenceService } from './presence.service';
import { KycStorage, STORAGE } from '../../common/storage';

export interface VehicleInput {
  plateNumber: string;
  vehicleType?: string | null;
  vehicleCategoryCode?: string | null;
  vin?: string | null;
  brand?: string | null;
  model?: string | null;
  year?: number | null;
  capacityKg: number;
  capacityM3?: number | null;
  imageKey?: string | null;
  orgId?: string | null;
  makeActive?: boolean;
}

const vehicleView = (v: any) =>
  v
    ? {
        id: v.id,
        plateNumber: v.plateNumber,
        vin: v.vin,
        vehicleType: v.vehicleType,
        vehicleCategoryCode: v.vehicleCategoryCode,
        brand: v.brand,
        model: v.model,
        year: v.year,
        capacityKg: v.capacityKg,
        capacityM3: v.capacityM3,
        imageKey: v.imageKey,
        status: v.status,
        verificationStatus: v.verificationStatus,
        verified: v.verificationStatus === 'VERIFIED',
        insuranceExpiry: v.insuranceExpiry,
        orgId: v.orgId,
        ownerDriverId: v.ownerDriverId,
        currentDriverId: v.currentDriverId,
        createdAt: v.createdAt,
        updatedAt: v.updatedAt,
      }
    : null;

export { vehicleView };

@Injectable()
export class DriverService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: Outbox,
    private readonly eligibility: EligibilityService,
    private readonly documents: DocumentsService,
    private readonly presence: PresenceService,
    private readonly clients: ServiceClients,
    @Inject(STORAGE) private readonly storage: KycStorage,
  ) {}

  /** Short-lived signed URL for a stored image key (profile photo, vehicle image); null when unavailable. */
  private async signed(key?: string | null): Promise<string | null> {
    if (!key) return null;
    return (await this.storage.downloadUrl(key).catch(() => null)) ?? null;
  }

  /**
   * Returns the driver row, creating it when the identity.user.registered event
   * has not arrived yet (or the account was made by an agent).
   */
  async ensureDriver(userId: string, opts: { fullName?: string; agentId?: string | null } = {}, db?: Tx) {
    const exec = db ?? this.prisma;
    const existing = await exec.driver.findUnique({ where: { id: userId } });
    if (existing) {
      if (opts.agentId && !existing.agentId) await exec.driver.update({ where: { id: userId }, data: { agentId: opts.agentId } });
      return existing;
    }
    let fullName = opts.fullName;
    if (fullName === undefined) {
      try {
        fullName = (await this.clients.getUser(userId)).fullName;
      } catch (err: any) {
        logger.warn({ err: err?.message }, 'Identity lookup failed while creating driver row');
        fullName = '';
      }
    }
    const create = async (tx: Tx) => {
      const again = await tx.driver.findUnique({ where: { id: userId } });
      if (again) return again;
      const d = await tx.driver.create({ data: { id: userId, fullName: fullName ?? '', agentId: opts.agentId ?? null, city: config.DEFAULT_CITY } });
      await this.outbox.add(tx, 'supply.driver_registered', { driverId: userId, userId, agentId: opts.agentId ?? null }, { aggregateId: userId, aggregateType: 'driver' });
      return d;
    };
    if (db) return create(db);
    try {
      return await this.prisma.$transaction(create);
    } catch (err: any) {
      // identity.user.registered and the first API call can create the row at the same time;
      // the loser of that race reads the row the winner wrote instead of returning 409.
      if (err?.code === 'P2002') {
        const row = await this.prisma.driver.findUnique({ where: { id: userId } });
        if (row) return row;
      }
      throw err;
    }
  }

  async profile(driverId: string) {
    await this.ensureDriver(driverId);
    const d = await this.prisma.driver.findUnique({
      where: { id: driverId },
      include: { activeVehicle: true, vehicles: { orderBy: { createdAt: 'desc' } }, documents: { orderBy: { createdAt: 'desc' } }, presence: true },
    });
    if (!d) throw ApiError.notFound('Driver profile not found', 'DRIVER_NOT_FOUND');
    const cases = await this.prisma.kycCase.findMany({ where: { ownerId: driverId }, orderBy: { createdAt: 'desc' }, take: 20 });
    const docs = await Promise.all(d.documents.map((doc) => this.documents.view(doc)));
    const elig = computeEligibility(d);
    const online = await this.presence.isOnline(driverId).catch(() => d.online);
    return {
      driverId: d.id,
      userId: d.id,
      fullName: d.fullName,
      city: d.city,
      role: 'DRIVER',
      approvalStatus: d.approvalStatus,
      kycStatus: d.kycStatus,
      nationalIdNumber: d.nationalIdNumber,
      licenseNumber: d.licenseNumber,
      languages: d.languages,
      preferredLanguage: d.preferredLanguage,
      profilePhotoKey: d.profilePhotoKey,
      profileImageUrl: await this.signed(d.profilePhotoKey),
      organizationId: d.orgId,
      orgId: d.orgId,
      agentId: d.agentId,
      activeVehicleId: d.activeVehicleId,
      activeVehicle: d.activeVehicle ? { ...vehicleView(d.activeVehicle), imageUrl: await this.signed(d.activeVehicle.imageKey) } : vehicleView(d.activeVehicle),
      vehicles: await Promise.all(d.vehicles.map(async (v) => ({ ...vehicleView(v), imageUrl: await this.signed(v.imageKey) }))),
      onlineStatus: online,
      online,
      activeTripId: d.activeTripId,
      ratingAvg: d.ratingAvg,
      ratingCount: d.ratingCount,
      completedTrips: d.completedTrips,
      cancelledTrips: d.cancelledTrips,
      isEligibleForMatching: d.isEligibleForMatching,
      eligibility: elig,
      penaltyBalanceSantim: d.penaltyBalanceSantim,
      insuranceExpiry: d.insuranceExpiry,
      documents: docs,
      kycCases: cases.map((c) => ({ id: c.id, type: c.type, status: c.status, vehicleId: c.vehicleId, submittedAt: c.submittedAt, decidedAt: c.decidedAt })),
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
    };
  }

  async updateMe(
    driverId: string,
    input: { nationalIdNumber?: string | null; licenseNumber?: string | null; languages?: string[]; preferredLanguage?: string | null; activeVehicleId?: string | null; profilePhotoKey?: string | null },
  ) {
    const current = await this.ensureDriver(driverId);
    if (input.activeVehicleId) await this.assertOwnVehicle(driverId, input.activeVehicleId);
    try {
      await this.prisma.$transaction(async (tx) => {
        if (input.activeVehicleId !== undefined && current.activeVehicleId && current.activeVehicleId !== input.activeVehicleId) {
          await tx.vehicle.update({ where: { id: current.activeVehicleId }, data: { currentDriverId: null } });
        }
        if (input.activeVehicleId) await tx.vehicle.update({ where: { id: input.activeVehicleId }, data: { currentDriverId: driverId } });
        await tx.driver.update({
          where: { id: driverId },
          data: {
            ...(input.nationalIdNumber !== undefined ? { nationalIdNumber: input.nationalIdNumber } : {}),
            ...(input.licenseNumber !== undefined ? { licenseNumber: input.licenseNumber } : {}),
            ...(input.languages !== undefined ? { languages: input.languages } : {}),
            ...(input.preferredLanguage !== undefined ? { preferredLanguage: input.preferredLanguage } : {}),
            ...(input.activeVehicleId !== undefined ? { activeVehicleId: input.activeVehicleId } : {}),
            ...(input.profilePhotoKey !== undefined ? { profilePhotoKey: input.profilePhotoKey } : {}),
          },
        });
        await this.eligibility.sync(driverId, tx);
      });
    } catch (err: any) {
      if (err?.code === 'P2002') throw ApiError.conflict('National ID or licence number is already registered', 'DUPLICATE_IDENTIFIER');
      throw err;
    }
    return this.profile(driverId);
  }

  private async assertOwnVehicle(driverId: string, vehicleId: string) {
    const v = await this.prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { ownerDriverId: true, currentDriverId: true } });
    if (!v) throw ApiError.badRequest('Vehicle not found', undefined, 'VEHICLE_NOT_FOUND');
    if (v.ownerDriverId && v.ownerDriverId !== driverId && v.currentDriverId !== driverId) {
      throw ApiError.forbidden('You can only assign vehicles owned by your account');
    }
  }

  // ---------------------------------------------------------------- vehicles

  resolveVehicleType(input: { vehicleType?: string | null; vehicleCategoryCode?: string | null }): string {
    const vt = input.vehicleType?.toUpperCase() ?? (input.vehicleCategoryCode ? CATEGORY_TO_VEHICLE_TYPE[input.vehicleCategoryCode.toUpperCase()] : undefined);
    if (!vt || !['PICKUP', 'MINI_TRUCK', 'MEDIUM_TRUCK', 'HEAVY_TRUCK'].includes(vt)) {
      throw ApiError.badRequest('vehicleType is required (PICKUP, MINI_TRUCK, MEDIUM_TRUCK, HEAVY_TRUCK) or a known vehicleCategoryCode', undefined, 'VEHICLE_TYPE_REQUIRED');
    }
    return vt;
  }

  async addVehicle(driverId: string, input: VehicleInput, db?: Tx) {
    await this.ensureDriver(driverId, {}, db);
    const vehicleType = this.resolveVehicleType(input);
    const run = async (tx: Tx) => {
      const dup = await tx.vehicle.findUnique({ where: { plateNumber: input.plateNumber.trim().toUpperCase() }, select: { id: true } });
      if (dup) throw ApiError.conflict('A vehicle with this plate number already exists', 'PLATE_TAKEN');
      const v = await tx.vehicle.create({
        data: {
          ownerDriverId: driverId,
          orgId: input.orgId ?? null,
          plateNumber: input.plateNumber.trim().toUpperCase(),
          vin: input.vin ?? null,
          vehicleType,
          vehicleCategoryCode: input.vehicleCategoryCode?.toUpperCase() ?? null,
          brand: input.brand ?? null,
          model: input.model ?? null,
          year: input.year ?? null,
          capacityKg: input.capacityKg,
          capacityM3: input.capacityM3 ?? null,
          imageKey: input.imageKey ?? null,
        },
      });
      const driver = await tx.driver.findUnique({ where: { id: driverId }, select: { activeVehicleId: true } });
      if (input.makeActive !== false && (!driver?.activeVehicleId || input.makeActive)) {
        await tx.driver.update({ where: { id: driverId }, data: { activeVehicleId: v.id } });
        await tx.vehicle.update({ where: { id: v.id }, data: { currentDriverId: driverId } });
      }
      await this.eligibility.sync(driverId, tx);
      return v;
    };
    try {
      return db ? await run(db) : await this.prisma.$transaction(run);
    } catch (err: any) {
      if (err?.code === 'P2002') throw ApiError.conflict('Plate number or VIN already registered', 'PLATE_TAKEN');
      throw err;
    }
  }

  async updateVehicle(driverId: string, vehicleId: string, input: Partial<VehicleInput> & { status?: string }) {
    const v = await this.prisma.vehicle.findUnique({ where: { id: vehicleId } });
    if (!v || v.ownerDriverId !== driverId) throw ApiError.notFound('Vehicle not found', 'VEHICLE_NOT_FOUND');
    // Changing identity fields of a verified vehicle sends it back to verification.
    const identityChange = (input.plateNumber && input.plateNumber.toUpperCase() !== v.plateNumber) || (input.vin && input.vin !== v.vin);
    const data: any = {
      ...(input.plateNumber ? { plateNumber: input.plateNumber.trim().toUpperCase() } : {}),
      ...(input.vin !== undefined ? { vin: input.vin } : {}),
      ...(input.brand !== undefined ? { brand: input.brand } : {}),
      ...(input.model !== undefined ? { model: input.model } : {}),
      ...(input.year !== undefined ? { year: input.year } : {}),
      ...(input.capacityKg !== undefined ? { capacityKg: input.capacityKg } : {}),
      ...(input.capacityM3 !== undefined ? { capacityM3: input.capacityM3 } : {}),
      ...(input.imageKey !== undefined ? { imageKey: input.imageKey } : {}),
      ...(input.vehicleCategoryCode !== undefined ? { vehicleCategoryCode: input.vehicleCategoryCode?.toUpperCase() ?? null } : {}),
      ...(input.vehicleType || input.vehicleCategoryCode ? { vehicleType: this.resolveVehicleType({ vehicleType: input.vehicleType ?? null, vehicleCategoryCode: input.vehicleCategoryCode ?? null }) } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(identityChange ? { verificationStatus: 'PENDING' } : {}),
    };
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.vehicle.update({ where: { id: vehicleId }, data });
        if (identityChange) await tx.driverDocument.updateMany({ where: { vehicleId, status: 'APPROVED' }, data: { status: 'PENDING' } });
        if (input.makeActive) {
          await tx.driver.update({ where: { id: driverId }, data: { activeVehicleId: vehicleId } });
          await tx.vehicle.update({ where: { id: vehicleId }, data: { currentDriverId: driverId } });
        }
        await this.eligibility.sync(driverId, tx);
      });
    } catch (err: any) {
      if (err?.code === 'P2002') throw ApiError.conflict('Plate number or VIN already registered', 'PLATE_TAKEN');
      throw err;
    }
    return vehicleView(await this.prisma.vehicle.findUnique({ where: { id: vehicleId } }));
  }

  async myVehicles(driverId: string) {
    const rows = await this.prisma.vehicle.findMany({ where: { OR: [{ ownerDriverId: driverId }, { currentDriverId: driverId }] }, orderBy: { createdAt: 'desc' } });
    return rows.map(vehicleView);
  }

  async eligibilityStatus(driverId: string) {
    await this.ensureDriver(driverId);
    const d = await this.eligibility.load(this.prisma, driverId);
    if (!d) throw ApiError.notFound('Driver profile not found', 'DRIVER_NOT_FOUND');
    const base = computeEligibility(d);
    const isOnline = await this.presence.isOnline(driverId).catch(() => d.online);
    const missing = [...base.missingRequirements];
    if (!isOnline) missing.push('Driver is offline (go online first)');
    if (d.activeTripId) missing.push('Driver is on an active trip');
    return { ...base, isOnline, onActiveTrip: !!d.activeTripId, eligible: missing.length === 0, missingRequirements: missing };
  }

  // ---------------------------------------------------------------- internal (Matching, Admin, Order)

  async snapshot(driverId: string) {
    const d = await this.prisma.driver.findUnique({ where: { id: driverId }, include: { activeVehicle: true } });
    if (!d) throw ApiError.notFound('Driver not found', 'DRIVER_NOT_FOUND');
    const online = await this.presence.isOnline(driverId).catch(() => d.online);
    return this.toSnapshot(d, online);
  }

  toSnapshot(d: any, online: boolean) {
    return {
      driverId: d.id,
      userId: d.id,
      fullName: d.fullName,
      status: d.approvalStatus,
      kycStatus: d.kycStatus,
      approved: d.approvalStatus === 'VERIFIED',
      online,
      activeTripId: d.activeTripId,
      orgId: d.orgId,
      ratingAvg: d.ratingAvg,
      ratingCount: d.ratingCount,
      completedTrips: d.completedTrips,
      cancelledTrips: d.cancelledTrips,
      acceptanceRate: acceptanceRate(d.acceptedJobs, d.totalOfferedJobs),
      preferredLanguage: d.preferredLanguage,
      isEligibleForMatching: d.isEligibleForMatching,
      lastTripEndedAt: d.lastTripEndedAt,
      idleSince: d.lastTripEndedAt ?? d.presence?.wentOnlineAt ?? null,
      activeVehicle: d.activeVehicle
        ? {
            id: d.activeVehicle.id,
            plateNumber: d.activeVehicle.plateNumber,
            vehicleType: d.activeVehicle.vehicleType,
            vehicleCategoryCode: d.activeVehicle.vehicleCategoryCode,
            capacityKg: d.activeVehicle.capacityKg,
            capacityM3: d.activeVehicle.capacityM3,
            brand: d.activeVehicle.brand,
            model: d.activeVehicle.model,
            verified: d.activeVehicle.verificationStatus === 'VERIFIED',
          }
        : null,
    };
  }

  /**
   * GET /internal/drivers/eligible — design 5.8 step 3: KYC approved, matching
   * vehicle with capacity, no active trip; locked drivers are dropped.
   */
  async eligible(ids: string[], req: { vehicleCategory?: string | null; weightKg?: number | null; volumeM3?: number | null }) {
    if (!ids.length) return [];
    const drivers = await this.prisma.driver.findMany({
      where: { id: { in: ids }, approvalStatus: 'VERIFIED', activeTripId: null, activeDispute: false },
      include: { activeVehicle: true, documents: true, presence: true },
    });
    const online = await this.presence.onlineMap(drivers.map((d) => d.id));
    const locks = await this.presence.lockedMap(drivers.map((d) => d.id));
    const now = new Date();
    return drivers
      .filter((d) => {
        if (!online.get(d.id) || locks.get(d.id)) return false;
        const elig = computeEligibility(d, now);
        if (!elig.eligible) return false;
        return vehicleFits(d.activeVehicle, req).fits;
      })
      .map((d) => this.toSnapshot(d, true));
  }

  async stats() {
    const [total, approved, onlineDb] = await Promise.all([
      this.prisma.driver.count(),
      this.prisma.driver.count({ where: { approvalStatus: 'VERIFIED' } }),
      this.prisma.driver.count({ where: { online: true } }),
    ]);
    const online = await this.presence.onlineCount().catch(() => onlineDb);
    return { online, total, approved };
  }

  // ---------------------------------------------------------------- admin

  async adminList(
    q: { kycStatus?: string; approvalStatus?: string; online?: string; onlineStatus?: string; isEligibleForMatching?: string; eligible?: string; search?: string; orgId?: string },
    page: PageParams,
  ) {
    const where: any = {};
    if (q.kycStatus) where.kycStatus = q.kycStatus.toUpperCase();
    if (q.approvalStatus) where.approvalStatus = q.approvalStatus.toUpperCase();
    const online = q.online ?? q.onlineStatus;
    if (online !== undefined) where.online = online === 'true';
    const elig = q.isEligibleForMatching ?? q.eligible;
    if (elig !== undefined) where.isEligibleForMatching = elig === 'true';
    if (q.orgId) where.orgId = q.orgId;
    if (q.search) where.OR = [{ fullName: { contains: q.search, mode: 'insensitive' } }, { licenseNumber: { contains: q.search } }, { nationalIdNumber: { contains: q.search } }];
    const [rows, total] = await Promise.all([
      this.prisma.driver.findMany({ where, include: { activeVehicle: true }, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.driver.count({ where }),
    ]);
    return { items: rows.map((d) => ({ ...this.toSnapshot(d, d.online), penaltyBalanceSantim: d.penaltyBalanceSantim, activeDispute: d.activeDispute, nationalIdNumber: d.nationalIdNumber, licenseNumber: d.licenseNumber, createdAt: d.createdAt })), total };
  }

  async adminGet(driverId: string) {
    return this.profile(driverId);
  }

  async adminUpdate(
    driverId: string,
    data: { isEligibleForMatching?: boolean; penaltyBalanceSantim?: number; orgId?: string | null; approvalStatus?: string; activeDispute?: boolean },
    adminId: string,
    reason?: string,
  ) {
    const d = await this.prisma.driver.findUnique({ where: { id: driverId } });
    if (!d) throw ApiError.notFound('Driver profile not found', 'DRIVER_NOT_FOUND');
    await this.prisma.driver.update({
      where: { id: driverId },
      data: {
        ...(data.isEligibleForMatching !== undefined ? { isEligibleForMatching: data.isEligibleForMatching } : {}),
        ...(data.penaltyBalanceSantim !== undefined ? { penaltyBalanceSantim: data.penaltyBalanceSantim } : {}),
        ...(data.orgId !== undefined ? { orgId: data.orgId } : {}),
        ...(data.approvalStatus !== undefined ? { approvalStatus: data.approvalStatus } : {}),
        ...(data.activeDispute !== undefined ? { activeDispute: data.activeDispute } : {}),
      },
    });
    if (data.approvalStatus === 'SUSPENDED') await this.presence.forceOffline(driverId, 'ADMIN_SUSPENDED');
    // A manual eligibility override is kept; other changes recompute it.
    if (data.isEligibleForMatching === undefined) await this.eligibility.sync(driverId);
    logger.info({ adminId, driverId, changes: data, reason }, 'Admin updated driver');
    return this.profile(driverId);
  }

  async analytics(driverId: string) {
    const d = await this.prisma.driver.findUnique({ where: { id: driverId } });
    if (!d) throw ApiError.notFound('Driver profile not found', 'DRIVER_NOT_FOUND');
    return {
      driverUserId: d.id,
      driverName: d.fullName,
      ratingAvg: d.ratingAvg,
      ratingCount: d.ratingCount,
      penaltyBalanceSantim: d.penaltyBalanceSantim,
      isEligibleForMatching: d.isEligibleForMatching,
      approvalStatus: d.approvalStatus,
      onlineStatus: d.online,
      activeDispute: d.activeDispute,
      completedTrips: d.completedTrips,
      cancelledTrips: d.cancelledTrips,
      totalOfferedJobs: d.totalOfferedJobs,
      acceptedJobs: d.acceptedJobs,
      acceptanceRate: acceptanceRate(d.acceptedJobs, d.totalOfferedJobs),
      /** Earnings and wallet balance are owned by Payment and Wallet (GET /api/v1/admin/wallets). */
      earningsSource: 'payment-service',
    };
  }

  async adminVehicles(q: { status?: string; vehicleType?: string; orgId?: string; verificationStatus?: string; search?: string }, page: PageParams) {
    const where: any = {};
    if (q.status) where.status = q.status.toUpperCase();
    if (q.vehicleType) where.vehicleType = q.vehicleType.toUpperCase();
    if (q.orgId) where.orgId = q.orgId;
    if (q.verificationStatus) where.verificationStatus = q.verificationStatus.toUpperCase();
    if (q.search) where.plateNumber = { contains: q.search.toUpperCase() };
    const [rows, total] = await Promise.all([
      this.prisma.vehicle.findMany({ where, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.vehicle.count({ where }),
    ]);
    return { items: rows.map(vehicleView), total };
  }

  async adminVehicle(id: string) {
    const v = await this.prisma.vehicle.findUnique({ where: { id }, include: { documents: true } });
    if (!v) throw ApiError.notFound('Vehicle not found', 'VEHICLE_NOT_FOUND');
    return { ...vehicleView(v), documents: await Promise.all(v.documents.map((doc) => this.documents.view(doc))) };
  }

  async adminVehicleStatus(id: string, status: string, adminId: string) {
    const v = await this.prisma.vehicle.findUnique({ where: { id } });
    if (!v) throw ApiError.notFound('Vehicle not found', 'VEHICLE_NOT_FOUND');
    await this.prisma.vehicle.update({ where: { id }, data: { status } });
    const drivers = await this.prisma.driver.findMany({ where: { activeVehicleId: id }, select: { id: true } });
    for (const d of drivers) await this.eligibility.sync(d.id);
    logger.info({ adminId, vehicleId: id, status }, 'Admin changed vehicle status');
    return vehicleView(await this.prisma.vehicle.findUnique({ where: { id } }));
  }

  async adminDocuments(q: { status?: string; type?: string; driverId?: string }, page: PageParams) {
    const where: any = {};
    if (q.status) where.status = q.status.toUpperCase();
    if (q.type) where.type = q.type.toUpperCase();
    if (q.driverId) where.driverId = q.driverId;
    const [rows, total] = await Promise.all([
      this.prisma.driverDocument.findMany({ where, include: { driver: { select: { id: true, fullName: true } }, vehicle: { select: { id: true, plateNumber: true } } }, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.driverDocument.count({ where }),
    ]);
    const items = await Promise.all(rows.map(async (r) => ({ ...(await this.documents.view(r)), driver: r.driver, vehicle: r.vehicle })));
    return { items, total };
  }
}
