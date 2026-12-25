import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { etbToSantim } from '@yc/contracts';
import { config } from '../../config';
import { logger } from '../../infra/messaging.module';
import { PrismaService } from '../../infra/prisma.service';
import { PricingAdminService } from './pricing-admin.service';

/** Initial catalog ported from the old prisma/seed.ts (seedPricing), ETB converted to santim. */
const VEHICLES = [
  { code: 'PICKUP', name: 'Pickup', baseFare: 1000, minimumFare: 1000, perKmRate: 25, defaultWeightKg: 1000, defaultVolumeM3: 3, minimumVolumeM3: null, sortOrder: 1 },
  { code: 'VAN', name: 'Van', baseFare: 1500, minimumFare: 1500, perKmRate: 35, defaultWeightKg: 1500, defaultVolumeM3: 8, minimumVolumeM3: null, sortOrder: 2 },
  { code: 'ISUZU', name: 'Isuzu', baseFare: 2000, minimumFare: 2000, perKmRate: 45, defaultWeightKg: 3000, defaultVolumeM3: 12, minimumVolumeM3: null, sortOrder: 3 },
  { code: 'SINO_TRUCK', name: 'Sino Truck', baseFare: 5000, minimumFare: 5000, perKmRate: 90, defaultWeightKg: 10000, defaultVolumeM3: 25, minimumVolumeM3: 12, sortOrder: 4 },
];

const UNITS = [
  { code: 'LOAD', name: 'Load', symbol: 'load', allowDecimals: false },
  { code: 'M3', name: 'Cubic meter', symbol: 'm3', allowDecimals: true },
  { code: 'TONNE', name: 'Tonne', symbol: 't', allowDecimals: true },
  { code: 'BAG', name: 'Bag', symbol: 'bag', allowDecimals: false },
  { code: 'PIECE', name: 'Piece', symbol: 'pc', allowDecimals: false },
  { code: 'KG', name: 'Kilogram', symbol: 'kg', allowDecimals: true },
];

type Link = [unitCode: string, isDefault: boolean, kgPerUnit: number, m3PerUnit: number];
interface Mat {
  code: string;
  name: string;
  parent?: string;
  sortOrder: number;
  units: Link[];
}

const SAND: Link[] = [['M3', true, 1600, 1], ['LOAD', false, 19200, 12]];
const MATERIALS: Mat[] = [
  { code: 'SAND', name: 'Sand', sortOrder: 1, units: SAND },
  { code: 'SAND_RIVER', name: 'River sand', parent: 'SAND', sortOrder: 1, units: SAND },
  { code: 'SAND_QUARRY', name: 'Quarry sand', parent: 'SAND', sortOrder: 2, units: [['M3', true, 1650, 1], ['LOAD', false, 19800, 12]] },
  { code: 'SAND_FINE', name: 'Fine sand', parent: 'SAND', sortOrder: 3, units: [['M3', true, 1550, 1], ['LOAD', false, 18600, 12]] },
  { code: 'GRAVEL', name: 'Gravel and stone', sortOrder: 2, units: [['TONNE', true, 1000, 0.6667], ['M3', false, 1500, 1], ['LOAD', false, 18000, 12]] },
  { code: 'GRAVEL_AGGREGATE', name: 'Aggregate', parent: 'GRAVEL', sortOrder: 1, units: [['TONNE', true, 1000, 0.6667], ['M3', false, 1500, 1], ['LOAD', false, 18000, 12]] },
  { code: 'GRAVEL_RUBBLE', name: 'Rubble', parent: 'GRAVEL', sortOrder: 2, units: [['TONNE', true, 1000, 0.69], ['M3', false, 1450, 1], ['LOAD', false, 17400, 12]] },
  { code: 'CEMENT', name: 'Cement', sortOrder: 3, units: [['BAG', true, 50, 0.035], ['LOAD', false, 600, 4.2]] },
  { code: 'CEMENT_BAG', name: 'Cement 50 kg bag', parent: 'CEMENT', sortOrder: 1, units: [['BAG', true, 50, 0.035], ['LOAD', false, 600, 4.2]] },
  { code: 'BRICKS', name: 'Bricks and blocks', sortOrder: 4, units: [['PIECE', true, 5, 0.005], ['LOAD', false, 20000, 15]] },
  { code: 'BRICK_STANDARD', name: 'Brick', parent: 'BRICKS', sortOrder: 1, units: [['PIECE', true, 2.5, 0.0015], ['LOAD', false, 30000, 18]] },
  { code: 'BLOCK_HOLLOW', name: 'Block', parent: 'BRICKS', sortOrder: 2, units: [['PIECE', true, 15, 0.012], ['LOAD', false, 18000, 14.4]] },
  { code: 'FURNITURE', name: 'Furniture', sortOrder: 5, units: [['PIECE', true, 35, 0.8]] },
  { code: 'FURN_SOFA', name: 'Sofa', parent: 'FURNITURE', sortOrder: 1, units: [['PIECE', true, 60, 1.5]] },
  { code: 'FURN_BED', name: 'Bed', parent: 'FURNITURE', sortOrder: 2, units: [['PIECE', true, 50, 1.2]] },
  { code: 'FURN_WARDROBE', name: 'Wardrobe', parent: 'FURNITURE', sortOrder: 3, units: [['PIECE', true, 70, 1.8]] },
  { code: 'FURN_TABLE', name: 'Table', parent: 'FURNITURE', sortOrder: 4, units: [['PIECE', true, 25, 0.6]] },
  { code: 'FURN_CHAIR', name: 'Chair', parent: 'FURNITURE', sortOrder: 5, units: [['PIECE', true, 6, 0.15]] },
  { code: 'APPLIANCES', name: 'Appliances', sortOrder: 6, units: [['PIECE', true, 40, 0.4]] },
  { code: 'APP_FRIDGE', name: 'Refrigerator', parent: 'APPLIANCES', sortOrder: 1, units: [['PIECE', true, 65, 0.8]] },
  { code: 'APP_WASHER', name: 'Washing machine', parent: 'APPLIANCES', sortOrder: 2, units: [['PIECE', true, 70, 0.4]] },
  { code: 'APP_COOKER', name: 'Cooker', parent: 'APPLIANCES', sortOrder: 3, units: [['PIECE', true, 45, 0.4]] },
  { code: 'APP_TV', name: 'TV', parent: 'APPLIANCES', sortOrder: 4, units: [['PIECE', true, 15, 0.15]] },
  { code: 'BOXES_BAGS', name: 'Boxes and bags', sortOrder: 7, units: [['PIECE', true, 15, 0.08]] },
  { code: 'BOX_STANDARD', name: 'Box', parent: 'BOXES_BAGS', sortOrder: 1, units: [['PIECE', true, 15, 0.08]] },
  { code: 'BAG_SACK', name: 'Bag', parent: 'BOXES_BAGS', sortOrder: 2, units: [['PIECE', true, 15, 0.06]] },
  { code: 'MATTRESS', name: 'Mattress', parent: 'BOXES_BAGS', sortOrder: 3, units: [['PIECE', true, 25, 0.6]] },
  { code: 'HOUSE_MOVE', name: 'Whole-house move', sortOrder: 8, units: [['LOAD', true, 1400, 12]] },
  { code: 'MOVE_STUDIO', name: 'Studio', parent: 'HOUSE_MOVE', sortOrder: 1, units: [['LOAD', true, 600, 6]] },
  { code: 'MOVE_1BED', name: '1 bedroom', parent: 'HOUSE_MOVE', sortOrder: 2, units: [['LOAD', true, 1400, 12]] },
  { code: 'MOVE_2BED', name: '2 bedrooms', parent: 'HOUSE_MOVE', sortOrder: 3, units: [['LOAD', true, 2800, 22]] },
];

/** [materialCode, unitCode, vehicleCode | null, rate ETB] — "provisional" rates from the old seed. */
const RATES: Array<[string, string, string | null, number]> = [
  ['SAND', 'LOAD', null, 1200], ['SAND', 'M3', null, 100], ['SAND_RIVER', 'LOAD', 'SINO_TRUCK', 1500], ['SAND_RIVER', 'M3', 'SINO_TRUCK', 90],
  ['CEMENT', 'BAG', null, 6], ['CEMENT', 'LOAD', null, 1200],
  ['GRAVEL', 'TONNE', null, 80], ['GRAVEL', 'M3', null, 128], ['GRAVEL', 'LOAD', null, 1500],
  ['BRICKS', 'PIECE', null, 3], ['BRICKS', 'LOAD', null, 1500],
  ['FURNITURE', 'PIECE', null, 80], ['FURN_SOFA', 'PIECE', null, 120], ['FURN_BED', 'PIECE', null, 100], ['FURN_WARDROBE', 'PIECE', null, 140], ['FURN_CHAIR', 'PIECE', null, 25],
  ['APPLIANCES', 'PIECE', null, 100], ['APP_FRIDGE', 'PIECE', null, 150], ['APP_WASHER', 'PIECE', null, 120], ['APP_TV', 'PIECE', null, 60],
  ['BOXES_BAGS', 'PIECE', null, 25], ['MATTRESS', 'PIECE', null, 50],
  ['HOUSE_MOVE', 'LOAD', null, 3500], ['MOVE_STUDIO', 'LOAD', null, 2500], ['MOVE_1BED', 'LOAD', null, 3500], ['MOVE_2BED', 'LOAD', null, 5500],
];

/** Runs once on startup when the catalog is empty and SEED_PRICING=true. Idempotent. */
@Injectable()
export class PricingSeed implements OnApplicationBootstrap {
  constructor(
    private readonly prisma: PrismaService,
    private readonly admin: PricingAdminService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!config.SEED_PRICING) return;
    try {
      if ((await this.prisma.vehicleCategory.count()) > 0) return;
      await this.seed();
      logger.info('Pricing catalog seeded and published as version 1');
    } catch (err: any) {
      logger.error({ err: err?.message }, 'Pricing seed failed');
    }
  }

  async seed(): Promise<void> {
    const vehicleId = new Map<string, string>();
    for (const v of VEHICLES) {
      const row = await this.prisma.vehicleCategory.upsert({
        where: { code: v.code },
        update: {},
        create: {
          code: v.code,
          name: v.name,
          baseFareSantim: etbToSantim(v.baseFare),
          minimumFareSantim: etbToSantim(v.minimumFare),
          perKmRateSantim: etbToSantim(v.perKmRate),
          defaultWeightKg: v.defaultWeightKg,
          defaultVolumeM3: v.defaultVolumeM3,
          minimumVolumeM3: v.minimumVolumeM3,
          minimumVolumeEnforcement: 'BLOCK',
          sortOrder: v.sortOrder,
        },
      });
      vehicleId.set(v.code, row.id);
    }
    const unitId = new Map<string, string>();
    for (const u of UNITS) {
      const row = await this.prisma.unit.upsert({ where: { code: u.code }, update: {}, create: u });
      unitId.set(u.code, row.id);
    }
    const materialId = new Map<string, string>();
    for (const m of MATERIALS) {
      const defaultUnit = m.units.find((l) => l[1])?.[0];
      const row = await this.prisma.materialCategory.upsert({
        where: { code: m.code },
        update: {},
        create: {
          code: m.code,
          name: m.name,
          sortOrder: m.sortOrder,
          parentId: m.parent ? materialId.get(m.parent)! : null,
          defaultUnitId: defaultUnit ? unitId.get(defaultUnit)! : null,
        },
      });
      materialId.set(m.code, row.id);
      for (const [unitCode, isDefault, kgPerUnit, m3PerUnit] of m.units) {
        await this.prisma.material.upsert({
          where: { materialCategoryId_unitId: { materialCategoryId: row.id, unitId: unitId.get(unitCode)! } },
          update: {},
          create: { materialCategoryId: row.id, unitId: unitId.get(unitCode)!, isDefault, kgPerUnit, m3PerUnit },
        });
      }
    }
    for (const [mat, unit, vehicle, etb] of RATES) {
      const where = { materialCategoryId: materialId.get(mat)!, unitId: unitId.get(unit)!, vehicleCategoryId: vehicle ? vehicleId.get(vehicle)! : null };
      if (!(await this.prisma.rateCard.findFirst({ where }))) {
        await this.prisma.rateCard.create({ data: { ...where, rateSantim: etbToSantim(etb), effectiveFrom: new Date('2020-01-01T00:00:00Z') } });
      }
    }
    await this.prisma.taxRule.upsert({ where: { code: 'VAT' }, update: {}, create: { code: 'VAT', name: 'Value added tax', rateBps: 1500 } });
    await this.prisma.platformFeeRule.upsert({ where: { code: 'DEFAULT' }, update: {}, create: { code: 'DEFAULT', rateBps: 500 } });
    const surcharges = [
      { kind: 'SERVICE', code: 'fragile', amountSantim: 30000 },
      { kind: 'SERVICE', code: 'liftgate', amountSantim: 25000 },
      { kind: 'SEASONAL', code: 'seasonalRate', rateBps: 0 },
      { kind: 'FLAG', code: 'returnDistanceChargeable', enabled: false },
    ];
    for (const s of surcharges) {
      await this.prisma.surcharge.upsert({ where: { kind_code: { kind: s.kind, code: s.code } }, update: {}, create: s });
    }
    if (!(await this.prisma.catalogVersion.findFirst({ where: { status: 'PUBLISHED' } }))) {
      const v = await this.admin.createVersion('Initial seeded pricing catalog', null);
      await this.admin.publishVersion(v.id, null);
    }
  }
}
