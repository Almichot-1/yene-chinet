import { Injectable } from '@nestjs/common';
import { ApiError, OrderStatus, rateToBps } from '@yc/contracts';
import { Outbox } from '@yc/kafka-kit';
import { logger } from '../../infra/messaging.module';
import { PrismaService } from '../../infra/prisma.service';
import { CatalogService } from './catalog.service';
import { DistanceService } from './distance.service';
import { CatalogAuditAction } from './pricing.types';
import type { QuoteRequest } from './pricing.dto';
import { QuoteService } from './quote.service';

const buildCodeBase = (value: string, maxLength: number, fallback: string): string => {
  const normalized = value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLength);
  return normalized || fallback;
};

/** Admin catalog management (ported from the old pricing.admin.service.ts). */
@Injectable()
export class PricingAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly quotes: QuoteService,
    private readonly distance: DistanceService,
    private readonly outbox: Outbox,
  ) {}

  async audit(actor: string | null, action: CatalogAuditAction, entity: string, entityId: string | null, oldValue: unknown, newValue: unknown, reason?: string, versionId?: string | null) {
    try {
      await this.prisma.priceAudit.create({
        data: {
          actorUserId: actor,
          action,
          entity,
          entityId,
          oldValue: (oldValue ?? undefined) as any,
          newValue: (newValue ?? undefined) as any,
          reason: reason ?? null,
          versionId: versionId ?? null,
        },
      });
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'Price audit write failed'); // never blocks the operation
    }
  }

  private async uniqueCode(find: (code: string) => Promise<unknown>, value: string, max: number, fallback: string): Promise<string> {
    const base = buildCodeBase(value, max, fallback);
    let candidate = base;
    let suffix = 1;
    while (await find(candidate)) {
      suffix += 1;
      const s = `_${suffix}`;
      candidate = `${base.slice(0, max - s.length)}${s}`;
    }
    return candidate;
  }

  async getAdminCatalog() {
    const [vehicles, units, materials, rates, rules, versions] = await Promise.all([
      this.prisma.vehicleCategory.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.unit.findMany({ orderBy: { code: 'asc' } }),
      this.getMaterials(),
      this.getRates(),
      this.getTripRules(),
      this.prisma.catalogVersion.findMany({ orderBy: { version: 'desc' }, select: versionSelect }),
    ]);
    return { vehicles, units, materials, rates, rules, versions };
  }

  // ---------------------------------------------------------------- vehicles
  getVehicles() {
    return this.prisma.vehicleCategory.findMany({ orderBy: { sortOrder: 'asc' } });
  }

  async upsertVehicle(payload: any, actor: string) {
    const existing = payload.id ? await this.prisma.vehicleCategory.findUnique({ where: { id: payload.id } }) : null;
    if (payload.id && !existing) throw ApiError.notFound('Vehicle category not found');
    const maxVolume = payload.defaultVolumeM3 !== undefined ? payload.defaultVolumeM3 : existing?.defaultVolumeM3;
    if (payload.minimumVolumeM3 != null && maxVolume == null) throw ApiError.badRequest('defaultVolumeM3 is required when minimumVolumeM3 is set');
    if (payload.minimumVolumeM3 != null && maxVolume != null && payload.minimumVolumeM3 > maxVolume) {
      throw ApiError.badRequest('minimumVolumeM3 cannot exceed defaultVolumeM3');
    }
    const { id, ...data } = payload;
    const result = id
      ? await this.prisma.vehicleCategory.update({ where: { id }, data })
      : await this.prisma.vehicleCategory.create({ data });
    await this.audit(actor, existing ? 'UPDATE' : 'CREATE', 'VehicleCategory', result.id, existing, payload);
    this.catalog.invalidate();
    return result;
  }

  async deleteVehicle(id: string, actor: string) {
    const existing = await this.prisma.vehicleCategory.findUnique({ where: { id } });
    if (!existing) throw ApiError.notFound('Vehicle category not found');
    // Old rule: retire instead of delete when anything still references it.
    const refs = (await this.prisma.rateCard.count({ where: { vehicleCategoryId: id } })) + (await this.prisma.order.count({ where: { vehicleCategoryId: id } }));
    if (refs > 0) {
      const result = await this.prisma.vehicleCategory.update({ where: { id }, data: { isActive: false } });
      await this.audit(actor, 'RETIRE', 'VehicleCategory', id, existing, result, 'Deactivated because rates or orders reference it');
      this.catalog.invalidate();
      return result;
    }
    const result = await this.prisma.vehicleCategory.delete({ where: { id } });
    await this.audit(actor, 'DELETE', 'VehicleCategory', id, existing, null);
    this.catalog.invalidate();
    return result;
  }

  // ---------------------------------------------------------------- units
  getUnits() {
    return this.prisma.unit.findMany({ orderBy: { code: 'asc' } });
  }

  async upsertUnit(payload: any, actor: string) {
    const { id, code, ...data } = payload;
    const existing = id ? await this.prisma.unit.findUnique({ where: { id } }) : null;
    if (id && !existing) throw ApiError.notFound('Unit not found');
    const result = id
      ? await this.prisma.unit.update({ where: { id }, data })
      : await this.prisma.unit.create({
          data: { ...data, code: code || (await this.uniqueCode((c) => this.prisma.unit.findUnique({ where: { code: c } }), data.symbol?.trim() || data.name, 32, 'UNIT')) },
        });
    await this.audit(actor, existing ? 'UPDATE' : 'CREATE', 'Unit', result.id, existing, { ...data, code: result.code });
    this.catalog.invalidate();
    return result;
  }

  async deleteUnit(id: string, actor: string) {
    const existing = await this.prisma.unit.findUnique({ where: { id } });
    if (!existing) throw ApiError.notFound('Unit not found');
    if ((await this.prisma.rateCard.count({ where: { unitId: id, isActive: true } })) > 0) {
      throw ApiError.badRequest('Cannot delete unit: active item rates reference this unit.', undefined, 'UNIT_IN_USE');
    }
    if ((await this.prisma.material.count({ where: { unitId: id } })) > 0) {
      throw ApiError.badRequest('Cannot delete unit: material categories reference this unit.', undefined, 'UNIT_IN_USE');
    }
    const result = await this.prisma.unit.delete({ where: { id } });
    await this.audit(actor, 'DELETE', 'Unit', id, existing, null);
    this.catalog.invalidate();
    return result;
  }

  // ---------------------------------------------------------------- materials
  getMaterials() {
    return this.prisma.materialCategory.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { units: { include: { unit: true } }, children: { include: { units: { include: { unit: true } } } } },
    });
  }

  async upsertMaterial(payload: any, actor: string) {
    const { units, code, id, ...data } = payload;
    const existing = id ? await this.prisma.materialCategory.findUnique({ where: { id }, include: { units: true } }) : null;
    if (id && !existing) throw ApiError.notFound('Material category not found');
    if (data.parentId && data.parentId === id) throw ApiError.badRequest('A material cannot be its own parent');
    const result = await this.prisma.$transaction(async (tx) => {
      const category = id
        ? await tx.materialCategory.update({ where: { id }, data })
        : await tx.materialCategory.create({
            data: { ...data, code: code || (await this.uniqueCode((c) => tx.materialCategory.findUnique({ where: { code: c } }), data.name, 64, 'MATERIAL')) },
          });
      if (Array.isArray(units)) {
        await tx.material.deleteMany({ where: { materialCategoryId: category.id } });
        if (units.length) {
          await tx.material.createMany({
            data: units.map((u: any) => ({
              materialCategoryId: category.id,
              unitId: u.unitId,
              isDefault: u.isDefault ?? false,
              kgPerUnit: Number(u.kgPerUnit ?? 0),
              m3PerUnit: Number(u.m3PerUnit ?? 0),
            })),
          });
        }
      }
      return tx.materialCategory.findUnique({ where: { id: category.id }, include: { units: { include: { unit: true } } } });
    });
    await this.audit(actor, existing ? 'UPDATE' : 'CREATE', 'MaterialCategory', result?.id ?? null, existing, payload);
    this.catalog.invalidate();
    return result;
  }

  async deleteMaterial(id: string, actor: string) {
    const existing = await this.prisma.materialCategory.findUnique({ where: { id } });
    if (!existing) throw ApiError.notFound('Material category not found');
    if ((await this.prisma.materialCategory.count({ where: { parentId: id } })) > 0) {
      throw ApiError.badRequest('Cannot delete material: child subcategories exist.', undefined, 'MATERIAL_HAS_CHILDREN');
    }
    if ((await this.prisma.rateCard.count({ where: { materialCategoryId: id, isActive: true } })) > 0) {
      const result = await this.prisma.materialCategory.update({ where: { id }, data: { isActive: false } });
      await this.audit(actor, 'RETIRE', 'MaterialCategory', id, existing, result, 'Deactivated because active item rates reference this material');
      this.catalog.invalidate();
      return result;
    }
    const result = await this.prisma.materialCategory.delete({ where: { id } });
    await this.audit(actor, 'DELETE', 'MaterialCategory', id, existing, null);
    this.catalog.invalidate();
    return result;
  }

  // ---------------------------------------------------------------- rate cards
  getRates() {
    return this.prisma.rateCard.findMany({
      include: { tiers: true, materialCategory: true, unit: true, vehicleCategory: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async upsertRate(payload: any, actor: string) {
    const { tiers = [], id, ...data } = payload;
    const existing = id ? await this.prisma.rateCard.findUnique({ where: { id }, include: { tiers: true } }) : null;
    if (id && !existing) throw ApiError.notFound('Item rate not found');
    const rows = tiers.map((t: any) => ({ minQty: Number(t.minQty), maxQty: t.maxQty == null ? null : Number(t.maxQty), rateSantim: t.rateSantim }));
    const fields = {
      ...data,
      vehicleCategoryId: data.vehicleCategoryId ?? null,
      ...(data.effectiveFrom ? { effectiveFrom: new Date(data.effectiveFrom) } : {}),
      ...(data.effectiveTo !== undefined ? { effectiveTo: data.effectiveTo ? new Date(data.effectiveTo) : null } : {}),
    };
    const include = { tiers: true, materialCategory: true, unit: true, vehicleCategory: true } as const;
    const result = await this.prisma.$transaction(async (tx) => {
      if (id) {
        await tx.rateTier.deleteMany({ where: { rateCardId: id } });
        return tx.rateCard.update({ where: { id }, data: { ...fields, tiers: { create: rows } }, include });
      }
      return tx.rateCard.create({ data: { ...fields, tiers: { create: rows } }, include });
    });
    await this.audit(actor, existing ? 'UPDATE' : 'CREATE', 'RateCard', result.id, existing, payload);
    this.catalog.invalidate();
    return result;
  }

  async deleteRate(id: string, actor: string) {
    const existing = await this.prisma.rateCard.findUnique({ where: { id } });
    if (!existing) throw ApiError.notFound('Item rate not found');
    const result = await this.prisma.rateCard.delete({ where: { id } });
    await this.audit(actor, 'DELETE', 'RateCard', id, existing, null);
    this.catalog.invalidate();
    return result;
  }

  // ---------------------------------------------------------------- trip rules (tax, fee, surcharges)
  /** Old TripRule list shape [{ key, value }] built from tax_rules, platform_fee_rules and surcharges. */
  async getTripRules(): Promise<Array<{ key: string; value: unknown }>> {
    const snap = await this.catalog.loadDraftSnapshot();
    const r = snap.rules;
    return [
      { key: 'platformFeeRate', value: r.platformFeeBps / 10_000 },
      { key: 'returnDistanceChargeable', value: r.returnDistanceChargeable },
      { key: 'roadAdjustments', value: r.roadAdjustmentsSantim },
      { key: 'seasonalRate', value: r.seasonalBps / 10_000 },
      { key: 'serviceFees', value: r.serviceFeesSantim },
      { key: 'vatRate', value: r.vatBps / 10_000 },
    ];
  }

  async upsertTripRule(key: string, value: unknown, actor: string) {
    const before = (await this.getTripRules()).find((r) => r.key === key)?.value;
    const fraction = (v: unknown): number => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 1) throw ApiError.badRequest(`${key} must be a fraction between 0 and 1`);
      return rateToBps(n);
    };
    const santimMap = (v: unknown): Record<string, number> => {
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw ApiError.badRequest(`${key} must be an object of santim amounts`);
      const out: Record<string, number> = {};
      for (const [k, raw] of Object.entries(v as Record<string, unknown>)) {
        const n = Number(raw);
        if (!Number.isSafeInteger(n) || n < 0) throw ApiError.badRequest(`${key}.${k} must be a non-negative integer santim amount`);
        out[k] = n;
      }
      return out;
    };
    await this.prisma.$transaction(async (tx) => {
      switch (key) {
        case 'vatRate': {
          const rateBps = fraction(value);
          await tx.taxRule.upsert({ where: { code: 'VAT' }, update: { rateBps }, create: { code: 'VAT', name: 'Value added tax', rateBps } });
          break;
        }
        case 'platformFeeRate': {
          const rateBps = fraction(value);
          await tx.platformFeeRule.upsert({ where: { code: 'DEFAULT' }, update: { rateBps }, create: { code: 'DEFAULT', rateBps } });
          break;
        }
        case 'seasonalRate': {
          const rateBps = fraction(value);
          await tx.surcharge.upsert({ where: { kind_code: { kind: 'SEASONAL', code: 'seasonalRate' } }, update: { rateBps, enabled: true }, create: { kind: 'SEASONAL', code: 'seasonalRate', rateBps } });
          break;
        }
        case 'returnDistanceChargeable': {
          const enabled = value === true;
          await tx.surcharge.upsert({ where: { kind_code: { kind: 'FLAG', code: key } }, update: { enabled }, create: { kind: 'FLAG', code: key, enabled } });
          break;
        }
        case 'serviceFees':
        case 'roadAdjustments': {
          const kind = key === 'serviceFees' ? 'SERVICE' : 'ROAD';
          const map = santimMap(value);
          await tx.surcharge.deleteMany({ where: { kind, code: { notIn: Object.keys(map) } } });
          for (const [code, amountSantim] of Object.entries(map)) {
            await tx.surcharge.upsert({ where: { kind_code: { kind, code } }, update: { amountSantim, enabled: true }, create: { kind, code, amountSantim } });
          }
          break;
        }
        default:
          throw ApiError.badRequest(`Unknown trip rule ${key}`);
      }
    });
    await this.audit(actor, before === undefined ? 'CREATE' : 'UPDATE', 'TripRule', key, before, value, `TripRule key: ${key}`);
    this.catalog.invalidate();
    return { key, value };
  }

  async updateTripRulesBatch(rules: Record<string, unknown>, actor: string) {
    const results = [];
    for (const [key, value] of Object.entries(rules)) results.push(await this.upsertTripRule(key, value, actor));
    return results;
  }

  // ---------------------------------------------------------------- preview (working draft)
  async preview(req: QuoteRequest) {
    const snapshot = await this.catalog.loadDraftSnapshot();
    const distance = await this.quotes.resolveDistance(req);
    return this.quotes.priceWith(snapshot, req, distance);
  }

  // ---------------------------------------------------------------- versions and publish
  getVersions() {
    return this.prisma.catalogVersion.findMany({ orderBy: { version: 'desc' }, select: versionSelect });
  }

  async createVersion(notes: string | undefined, actor: string | null) {
    const latest = await this.prisma.catalogVersion.findFirst({ orderBy: { version: 'desc' } });
    const version = (latest?.version ?? 0) + 1;
    const result = await this.prisma.catalogVersion.create({ data: { version, status: 'DRAFT', notes: notes ?? null }, select: versionSelect });
    await this.audit(actor, 'CREATE', 'CatalogVersion', result.id, null, result, `Draft version ${version}`, result.id);
    return result;
  }

  /** Same checks as the old validateCatalogForPublish. */
  async validateForPublish(): Promise<string[]> {
    const errors: string[] = [];
    const snap = await this.catalog.loadDraftSnapshot();
    if (!snap.vehicles.length) errors.push('At least one vehicle category must be defined.');
    for (const v of snap.vehicles) {
      if (v.baseFareSantim < 0) errors.push(`Vehicle ${v.code}: baseFare cannot be negative.`);
      if (v.minimumFareSantim < 0) errors.push(`Vehicle ${v.code}: minimumFare cannot be negative.`);
      if (v.perKmRateSantim < 0) errors.push(`Vehicle ${v.code}: perKmRate cannot be negative.`);
    }
    for (const m of snap.materials) if (!m.units.length) errors.push(`Material "${m.name}" has no allowed units configured.`);
    const keys = new Set<string>();
    for (const r of snap.rates) {
      if (r.rateSantim < 0) errors.push(`Rate ${r.id} has negative value (${r.rateSantim}).`);
      for (const t of r.tiers) if (t.rateSantim < 0) errors.push(`Tier in rate ${r.id} has negative rate (${t.rateSantim}).`);
      const key = `${r.materialCategoryId}:${r.unitId}:${r.vehicleCategoryId ?? 'ALL'}`;
      if (keys.has(key)) errors.push(`Overlapping active rate found for material/unit/vehicle: ${key}`);
      keys.add(key);
    }
    if (snap.rules.vatBps < 0 || snap.rules.vatBps > 10_000) errors.push('vatRate must be between 0 and 1.');
    if (snap.rules.platformFeeBps < 0 || snap.rules.platformFeeBps > 10_000) errors.push('platformFeeRate must be between 0 and 1.');
    return errors;
  }

  /**
   * Publish: freeze the working draft into the version's snapshot, archive the previous
   * published version, publish pricing.catalog_published (same transaction).
   */
  async publishVersion(id: string, actor: string | null) {
    const version = await this.prisma.catalogVersion.findUnique({ where: { id } });
    if (!version) throw ApiError.notFound('Catalog version not found', 'VERSION_NOT_FOUND');
    if (version.status !== 'DRAFT') throw ApiError.conflict('Only a DRAFT version can be published; published versions are immutable', 'VERSION_IMMUTABLE');
    const errors = await this.validateForPublish();
    if (errors.length) throw ApiError.unprocessable('Publish validation failed', 'CATALOG_INVALID', { errors });
    const draft = await this.catalog.loadDraftSnapshot();
    const snapshot = { ...draft, versionId: version.id, version: version.version };
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.catalogVersion.updateMany({ where: { status: 'PUBLISHED' }, data: { status: 'ARCHIVED' } });
      const published = await tx.catalogVersion.update({
        where: { id },
        data: { status: 'PUBLISHED', publishedAt: new Date(), publishedBy: actor, snapshot: snapshot as any },
        select: versionSelect,
      });
      await this.outbox.add(
        tx,
        'pricing.catalog_published',
        { versionId: published.id, version: published.version, publishedBy: actor },
        { aggregateId: published.id, aggregateType: 'catalog_version' },
      );
      return published;
    });
    await this.audit(actor, 'PUBLISH', 'CatalogVersion', id, null, result, `Published version ${result.version}`, id);
    this.catalog.invalidate();
    return result;
  }

  /** POST /admin/pricing/rates/publish (design 5.7): create a version from the draft and publish it. */
  async publishCurrent(notes: string | undefined, actor: string) {
    const v = await this.createVersion(notes, actor);
    return this.publishVersion(v.id, actor);
  }

  getAudit(limit = 100) {
    return this.prisma.priceAudit.findMany({ orderBy: { createdAt: 'desc' }, take: Math.min(500, Math.max(1, limit)) });
  }

  /**
   * Market performance and calibration (old getMarketPerformance): compares the first quote
   * of each completed order with its final locked price, per vehicle category.
   */
  async marketPerformance() {
    const done = [OrderStatus.DELIVERED, OrderStatus.COMPLETED];
    const [vehicles, orders, totalRequests] = await Promise.all([
      this.prisma.vehicleCategory.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.order.findMany({
        where: { status: { in: done } },
        select: { id: true, vehicleCategoryId: true, totalSantim: true, snapshots: { orderBy: { createdAt: 'asc' }, take: 1, select: { totalSantim: true } } },
        orderBy: { updatedAt: 'desc' },
        take: 500,
      }),
      this.prisma.order.count(),
    ]);
    const pairs = orders.map((o) => ({ vehicleCategoryId: o.vehicleCategoryId, est: o.snapshots[0]?.totalSantim ?? 0, fin: o.totalSantim ?? 0 })).filter((p) => p.est > 0 && p.fin > 0);
    const stats = (list: typeof pairs) => {
      const n = list.length;
      const sumEst = list.reduce((s, p) => s + p.est, 0);
      const sumFin = list.reduce((s, p) => s + p.fin, 0);
      const mpe = n ? Number(((list.reduce((s, p) => s + Math.abs(p.fin - p.est) / p.est, 0) / n) * 100).toFixed(1)) : 0;
      return { n, sumEst, sumFin, mpe };
    };
    const categoryStats = vehicles.map((v) => {
      const trips = pairs.filter((p) => p.vehicleCategoryId === v.id);
      const s = stats(trips);
      const avgEst = s.n ? Math.round(s.sumEst / s.n) : null;
      const avgFin = s.n ? Math.round(s.sumFin / s.n) : null;
      return {
        vehicleCategoryId: v.id,
        code: v.code,
        name: v.name,
        completedTripsCount: orders.filter((o) => o.vehicleCategoryId === v.id).length,
        avgEstimatedSantim: avgEst,
        avgFinalSantim: avgFin,
        accuracyRatio: avgEst && avgFin ? Number((avgFin / avgEst).toFixed(3)) : 1,
        meanPercentageError: s.mpe,
        status: s.mpe > 25 ? 'needs_calibration' : s.mpe > 10 ? 'fair' : 'optimal',
      };
    });
    const all = stats(pairs);
    return {
      kpis: {
        totalQuotesRequested: totalRequests,
        totalTripsCompleted: orders.length,
        conversionRate: totalRequests ? Number(((orders.length / totalRequests) * 100).toFixed(1)) : 0,
        overallAccuracyRatio: all.n && all.sumEst ? Number((all.sumFin / all.sumEst).toFixed(3)) : 1,
      },
      categoryStats,
    };
  }
}

const versionSelect = { id: true, version: true, status: true, notes: true, publishedAt: true, publishedBy: true, createdAt: true, updatedAt: true } as const;
