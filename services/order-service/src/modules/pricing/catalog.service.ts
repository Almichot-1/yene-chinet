import { Injectable } from '@nestjs/common';
import { config } from '../../config';
import { logger } from '../../infra/messaging.module';
import { PrismaService } from '../../infra/prisma.service';
import { RedisProvider } from '../../infra/redis.provider';
import type { CatalogMaterial, CatalogRate, CatalogRules, CatalogSnapshot, CatalogVehicle } from './pricing.types';
import { DEFAULT_RULES } from './pricing.types';

const REDIS_KEY = 'order:catalog:published';

/**
 * Catalog snapshots.
 * - The tables (vehicle_categories, materials, rate_cards, ...) are the admin's working draft.
 * - Publishing freezes the draft into catalog_versions.snapshot. Published versions never
 *   change (design 5.7): every customer quote is priced from the latest published snapshot.
 * - The admin preview prices from the working draft so changes can be tested before publishing.
 */
@Injectable()
export class CatalogService {
  private cache: { snapshot: CatalogSnapshot; expiresAt: number } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisProvider,
  ) {}

  invalidate(): void {
    this.cache = null;
    if (this.redis.ready()) void this.redis.client!.del(REDIS_KEY).catch(() => undefined);
  }

  /** Latest PUBLISHED snapshot (falls back to the working draft as version 0 when nothing is published yet). */
  async getPublished(): Promise<CatalogSnapshot> {
    if (this.cache && this.cache.expiresAt > Date.now()) return this.cache.snapshot;
    if (this.redis.ready()) {
      try {
        const raw = await this.redis.client!.get(REDIS_KEY);
        if (raw) {
          const snapshot = JSON.parse(raw) as CatalogSnapshot;
          this.cache = { snapshot, expiresAt: Date.now() + config.CATALOG_CACHE_SECONDS * 1000 };
          return snapshot;
        }
      } catch {
        /* cache miss */
      }
    }
    const published = await this.prisma.catalogVersion.findFirst({ where: { status: 'PUBLISHED' }, orderBy: { version: 'desc' } });
    let snapshot: CatalogSnapshot;
    if (published?.snapshot) {
      snapshot = { ...(published.snapshot as unknown as CatalogSnapshot), versionId: published.id, version: published.version };
    } else {
      logger.warn('No published catalog version — pricing from the working draft (version 0)');
      snapshot = await this.loadDraftSnapshot();
    }
    this.cache = { snapshot, expiresAt: Date.now() + config.CATALOG_CACHE_SECONDS * 1000 };
    if (this.redis.ready()) {
      void this.redis.client!.set(REDIS_KEY, JSON.stringify(snapshot), 'EX', config.CATALOG_CACHE_SECONDS).catch(() => undefined);
    }
    return snapshot;
  }

  /** Reads the working draft tables into a snapshot. */
  async loadDraftSnapshot(): Promise<CatalogSnapshot> {
    const [vehicles, units, materials, rates, taxes, fees, surcharges] = await Promise.all([
      this.prisma.vehicleCategory.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.unit.findMany({ where: { isActive: true }, orderBy: { code: 'asc' } }),
      this.prisma.materialCategory.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        include: { units: { include: { unit: true } } },
      }),
      this.prisma.rateCard.findMany({ where: { isActive: true }, include: { tiers: true } }),
      this.prisma.taxRule.findMany({ where: { isActive: true } }),
      this.prisma.platformFeeRule.findMany({ where: { isActive: true } }),
      this.prisma.surcharge.findMany(),
    ]);
    return {
      versionId: null,
      version: 0,
      vehicles: vehicles.map(
        (v): CatalogVehicle => ({
          id: v.id,
          code: v.code,
          name: v.name,
          baseFareSantim: v.baseFareSantim,
          minimumFareSantim: v.minimumFareSantim,
          perKmRateSantim: v.perKmRateSantim,
          defaultWeightKg: v.defaultWeightKg,
          defaultVolumeM3: v.defaultVolumeM3,
          minimumVolumeM3: v.minimumVolumeM3,
          minimumVolumeEnforcement: v.minimumVolumeEnforcement as CatalogVehicle['minimumVolumeEnforcement'],
          isActive: v.isActive,
          sortOrder: v.sortOrder,
        }),
      ),
      units: units.map((u) => ({ id: u.id, code: u.code, name: u.name, symbol: u.symbol, allowDecimals: u.allowDecimals })),
      materials: materials.map(
        (m): CatalogMaterial => ({
          id: m.id,
          parentId: m.parentId,
          code: m.code,
          name: m.name,
          isActive: m.isActive,
          defaultUnitId: m.defaultUnitId,
          units: m.units.map((u) => ({ unitId: u.unitId, unitCode: u.unit.code, isDefault: u.isDefault, kgPerUnit: u.kgPerUnit, m3PerUnit: u.m3PerUnit })),
        }),
      ),
      rates: rates.map(
        (r): CatalogRate => ({
          id: r.id,
          materialCategoryId: r.materialCategoryId,
          unitId: r.unitId,
          vehicleCategoryId: r.vehicleCategoryId,
          rateSantim: r.rateSantim,
          effectiveFrom: r.effectiveFrom.toISOString(),
          effectiveTo: r.effectiveTo ? r.effectiveTo.toISOString() : null,
          isActive: r.isActive,
          tiers: r.tiers.map((t) => ({ minQty: t.minQty, maxQty: t.maxQty, rateSantim: t.rateSantim })),
        }),
      ),
      rules: buildRules(taxes, fees, surcharges),
    };
  }

  /** Public catalog for the apps (old GET /pricing/catalog shape, money in santim). */
  async getPublicCatalog() {
    const snapshot = await this.getPublished();
    const knownUnits = new Set(snapshot.units.map((u) => u.id));
    const publicUnits = (m: CatalogMaterial) => m.units.filter((u) => knownUnits.has(u.unitId));
    const roots = snapshot.materials.filter((m) => m.parentId === null);
    return {
      version: snapshot.version,
      currency: 'ETB',
      vehicles: snapshot.vehicles
        .filter((v) => v.isActive)
        .map((v) => ({
          id: v.id,
          code: v.code,
          name: v.name,
          baseFareSantim: v.baseFareSantim,
          minimumFareSantim: v.minimumFareSantim,
          perKmRateSantim: v.perKmRateSantim,
          defaultWeightKg: v.defaultWeightKg,
          defaultVolumeM3: v.defaultVolumeM3,
          minimumVolumeM3: v.minimumVolumeM3,
          minimumVolumeEnforcement: v.minimumVolumeEnforcement,
          sortOrder: v.sortOrder,
        })),
      units: snapshot.units,
      materials: roots.map((root) => ({
        id: root.id,
        code: root.code,
        name: root.name,
        defaultUnitId: root.defaultUnitId,
        units: publicUnits(root),
        children: snapshot.materials
          .filter((m) => m.parentId === root.id)
          .map((child) => ({
            id: child.id,
            code: child.code,
            name: child.name,
            defaultUnitId: child.defaultUnitId ?? root.defaultUnitId,
            units: publicUnits(child).length ? publicUnits(child) : publicUnits(root),
          })),
      })),
      services: Object.keys(snapshot.rules.serviceFeesSantim),
      roadConditions: Object.keys(snapshot.rules.roadAdjustmentsSantim),
    };
  }
}

export function buildRules(
  taxes: Array<{ code: string; rateBps: number }>,
  fees: Array<{ code: string; rateBps: number }>,
  surcharges: Array<{ kind: string; code: string; amountSantim: number; rateBps: number; enabled: boolean }>,
): CatalogRules {
  const rules: CatalogRules = {
    ...DEFAULT_RULES,
    serviceFeesSantim: { ...DEFAULT_RULES.serviceFeesSantim },
    roadAdjustmentsSantim: {},
  };
  const vat = taxes.find((t) => t.code === 'VAT');
  if (vat) rules.vatBps = vat.rateBps;
  const fee = fees.find((f) => f.code === 'DEFAULT') ?? fees[0];
  if (fee) rules.platformFeeBps = fee.rateBps;
  for (const s of surcharges) {
    if (s.kind === 'SERVICE') {
      if (s.enabled) rules.serviceFeesSantim[s.code] = s.amountSantim;
      else delete rules.serviceFeesSantim[s.code];
    } else if (s.kind === 'ROAD' && s.enabled) {
      rules.roadAdjustmentsSantim[s.code] = s.amountSantim;
    } else if (s.kind === 'SEASONAL' && s.code === 'seasonalRate') {
      rules.seasonalBps = s.enabled ? s.rateBps : 0;
    } else if (s.kind === 'FLAG' && s.code === 'returnDistanceChargeable') {
      rules.returnDistanceChargeable = s.enabled;
    }
  }
  return rules;
}
