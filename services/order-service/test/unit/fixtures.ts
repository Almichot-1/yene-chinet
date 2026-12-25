import type { CatalogSnapshot } from '../../src/modules/pricing/pricing.types';

/** Old tests/pricing.engine.test.ts worked-example snapshot, ETB converted to santim. */
export const workedExampleSnapshot: CatalogSnapshot = {
  versionId: 'v1',
  version: 1,
  vehicles: [
    { id: 'veh-pickup', code: 'PICKUP', name: 'Pick-up', baseFareSantim: 100000, minimumFareSantim: 100000, perKmRateSantim: 2500, defaultWeightKg: 5000, defaultVolumeM3: 10, minimumVolumeM3: null, minimumVolumeEnforcement: 'BLOCK', isActive: true, sortOrder: 1 },
    { id: 'veh-isuzu', code: 'ISUZU', name: 'Isuzu', baseFareSantim: 200000, minimumFareSantim: 200000, perKmRateSantim: 4500, defaultWeightKg: 10000, defaultVolumeM3: 20, minimumVolumeM3: null, minimumVolumeEnforcement: 'BLOCK', isActive: true, sortOrder: 2 },
    { id: 'veh-sino', code: 'SINO_TRUCK', name: 'Sino Truck', baseFareSantim: 500000, minimumFareSantim: 500000, perKmRateSantim: 9000, defaultWeightKg: 40000, defaultVolumeM3: 50, minimumVolumeM3: null, minimumVolumeEnforcement: 'BLOCK', isActive: true, sortOrder: 3 },
  ],
  units: [
    { id: 'unit-m3', code: 'M3', name: 'Cubic meter', symbol: 'm3', allowDecimals: true },
    { id: 'unit-bag', code: 'BAG', name: 'Bag', symbol: 'bag', allowDecimals: false },
  ],
  materials: [
    { id: 'mat-sand', parentId: null, code: 'SAND', name: 'Sand', isActive: true, defaultUnitId: 'unit-m3', units: [{ unitId: 'unit-m3', unitCode: 'M3', isDefault: true, kgPerUnit: 1600, m3PerUnit: 1 }] },
    { id: 'mat-river-sand', parentId: 'mat-sand', code: 'SAND_RIVER', name: 'River sand', isActive: true, defaultUnitId: 'unit-m3', units: [{ unitId: 'unit-m3', unitCode: 'M3', isDefault: true, kgPerUnit: 1600, m3PerUnit: 1 }] },
    { id: 'mat-cement', parentId: null, code: 'CEMENT', name: 'Cement', isActive: true, defaultUnitId: 'unit-bag', units: [{ unitId: 'unit-bag', unitCode: 'BAG', isDefault: true, kgPerUnit: 50, m3PerUnit: 0.035 }] },
  ],
  rates: [
    { id: 'rate-sand-pickup', materialCategoryId: 'mat-sand', unitId: 'unit-m3', vehicleCategoryId: 'veh-pickup', rateSantim: 15000, effectiveFrom: '2020-01-01T00:00:00.000Z', effectiveTo: null, isActive: true, tiers: [] },
    { id: 'rate-sand-isuzu', materialCategoryId: 'mat-sand', unitId: 'unit-m3', vehicleCategoryId: 'veh-isuzu', rateSantim: 30000, effectiveFrom: '2020-01-01T00:00:00.000Z', effectiveTo: null, isActive: true, tiers: [] },
    { id: 'rate-sand-sino', materialCategoryId: 'mat-sand', unitId: 'unit-m3', vehicleCategoryId: 'veh-sino', rateSantim: 60000, effectiveFrom: '2020-01-01T00:00:00.000Z', effectiveTo: null, isActive: true, tiers: [] },
    { id: 'rate-riversand-all', materialCategoryId: 'mat-river-sand', unitId: 'unit-m3', vehicleCategoryId: null, rateSantim: 10000, effectiveFrom: '2020-01-01T00:00:00.000Z', effectiveTo: null, isActive: true, tiers: [] },
    { id: 'rate-cement-all', materialCategoryId: 'mat-cement', unitId: 'unit-bag', vehicleCategoryId: null, rateSantim: 600, effectiveFrom: '2020-01-01T00:00:00.000Z', effectiveTo: null, isActive: true, tiers: [{ minQty: 100, maxQty: null, rateSantim: 500 }] },
  ],
  rules: {
    vatBps: 1500,
    platformFeeBps: 500,
    returnDistanceChargeable: false,
    serviceFeesSantim: { fragile: 30000, liftgate: 25000 },
    roadAdjustmentsSantim: { 'mixed road': 20000, 'mixed road sino': 50000 },
    seasonalBps: 0,
  },
};
