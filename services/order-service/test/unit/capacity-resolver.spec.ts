import { checkCapacity } from '../../src/modules/pricing/engine/capacity';
import { resolveItemRate } from '../../src/modules/pricing/engine/rate-resolver';
import type { CatalogSnapshot } from '../../src/modules/pricing/pricing.types';

const base: CatalogSnapshot = {
  versionId: 'v1', version: 1, vehicles: [], units: [], rates: [],
  materials: [
    { id: 'mat-sand', parentId: null, code: 'SAND', name: 'Sand', isActive: true, defaultUnitId: 'unit-m3', units: [{ unitId: 'unit-m3', unitCode: 'M3', isDefault: true, kgPerUnit: 1600, m3PerUnit: 1 }] },
    { id: 'mat-light', parentId: null, code: 'LIGHT', name: 'Light bulk', isActive: true, defaultUnitId: 'unit-m3', units: [{ unitId: 'unit-m3', unitCode: 'M3', isDefault: true, kgPerUnit: 1, m3PerUnit: 10 }] },
    { id: 'mat-river', parentId: 'mat-sand', code: 'SAND_RIVER', name: 'River sand', isActive: true, defaultUnitId: 'unit-m3', units: [{ unitId: 'unit-m3', unitCode: 'M3', isDefault: true, kgPerUnit: 1600, m3PerUnit: 1 }] },
  ],
  rules: { vatBps: 1500, platformFeeBps: 500, returnDistanceChargeable: false, serviceFeesSantim: {}, roadAdjustmentsSantim: {}, seasonalBps: 0 },
};

describe('Capacity (old tests/pricing.capacity.test.ts)', () => {
  it('passes without limits', () => {
    const r = checkCapacity([{ materialCategoryId: 'mat-sand', unitId: 'unit-m3', quantity: 100 }], base, {});
    expect(r.fits).toBe(true);
    expect(r.weightKg).toBe(160000);
  });
  it('detects weight-only and volume-only breaches', () => {
    const w = checkCapacity([{ materialCategoryId: 'mat-sand', unitId: 'unit-m3', quantity: 4 }], base, { maxWeightKg: 5000, maxVolumeM3: 10 });
    expect(w.reasons).toHaveLength(1);
    expect(w.reasons[0]).toContain('weight');
    const v = checkCapacity([{ materialCategoryId: 'mat-light', unitId: 'unit-m3', quantity: 2 }], base, { maxWeightKg: 5000, maxVolumeM3: 10 });
    expect(v.reasons[0]).toContain('volume');
  });
  it('treats an exact boundary as fitting', () => {
    expect(checkCapacity([{ materialCategoryId: 'mat-sand', unitId: 'unit-m3', quantity: 1 }], base, { maxWeightKg: 1600, maxVolumeM3: 1 }).fits).toBe(true);
  });
  it('reports unknown conversions', () => {
    const r = checkCapacity(
      [
        { materialCategoryId: 'mat-missing', unitId: 'unit-m3', quantity: 1 },
        { materialCategoryId: 'mat-sand', unitId: 'unit-missing', quantity: 1 },
      ],
      base,
      { maxWeightKg: 5000 },
    );
    expect(r.unknownConversions).toEqual(['mat-missing', 'Sand/unit-missing']);
  });
  it('blocks below the minimum volume, warns when conversions are unknown', () => {
    const r = checkCapacity([{ materialCategoryId: 'mat-sand', unitId: 'unit-m3', quantity: 2 }], base, { maxVolumeM3: 25, minimumVolumeM3: 12, minimumVolumeEnforcement: 'BLOCK' });
    expect(r.minimumVolumeBlocked).toBe(true);
    expect(r.fits).toBe(false);
    const u = checkCapacity(
      [
        { materialCategoryId: 'mat-sand', unitId: 'unit-m3', quantity: 2 },
        { materialCategoryId: 'mat-missing', unitId: 'unit-m3', quantity: 1 },
      ],
      base,
      { minimumVolumeM3: 12 },
    );
    expect(u.fits).toBe(true);
    expect(u.warnings[0]).toContain('could not be fully verified');
  });
});

const PAST = '2020-01-01T00:00:00.000Z';
const rate = (id: string, mat: string, veh: string | null, s: number, o: any = {}) => ({
  id, materialCategoryId: mat, unitId: o.unitId ?? 'unit-m3', vehicleCategoryId: veh, rateSantim: s,
  effectiveFrom: o.effectiveFrom ?? PAST, effectiveTo: o.effectiveTo ?? null, isActive: o.isActive ?? true, tiers: o.tiers ?? [],
});
const item = { materialCategoryId: 'mat-river', unitId: 'unit-m3', quantity: 2 };

describe('Rate resolver (old tests/pricing.rate-resolver.test.ts)', () => {
  it('prefers SUBCATEGORY_VEHICLE, then SUBCATEGORY_ALL, CATEGORY_VEHICLE, CATEGORY_ALL', () => {
    const all = [rate('a', 'mat-river', 'veh-p', 111), rate('b', 'mat-river', null, 222), rate('c', 'mat-sand', 'veh-p', 333), rate('d', 'mat-sand', null, 444)];
    expect(resolveItemRate({ ...base, rates: all }, item, 'veh-p')).toMatchObject({ rateSantim: 111, source: 'SUBCATEGORY_VEHICLE' });
    expect(resolveItemRate({ ...base, rates: all.slice(1) }, item, 'veh-p')).toMatchObject({ rateSantim: 222, source: 'SUBCATEGORY_ALL' });
    expect(resolveItemRate({ ...base, rates: all.slice(2) }, item, 'veh-p')).toMatchObject({ rateSantim: 333, source: 'CATEGORY_VEHICLE' });
    expect(resolveItemRate({ ...base, rates: all.slice(3) }, item, 'veh-p')).toMatchObject({ rateSantim: 444, source: 'CATEGORY_ALL' });
    expect(resolveItemRate(base, item, 'veh-p')).toBeNull();
  });
  it('ignores future, expired and inactive rates; picks the newest live rate', () => {
    const r = [rate('f', 'mat-sand', null, 1, { effectiveFrom: '2999-01-01T00:00:00.000Z' }), rate('e', 'mat-sand', null, 2, { effectiveTo: '2021-01-01T00:00:00.000Z' }), rate('l', 'mat-sand', null, 3)];
    expect(resolveItemRate({ ...base, rates: r }, item, 'veh-p')?.rateSantim).toBe(3);
    expect(resolveItemRate({ ...base, rates: [rate('i', 'mat-sand', null, 5, { isActive: false })] }, item, 'veh-p')).toBeNull();
    const two = [rate('o', 'mat-sand', null, 10, { effectiveFrom: '2020-01-01T00:00:00.000Z' }), rate('n', 'mat-sand', null, 20, { effectiveFrom: '2022-01-01T00:00:00.000Z' })];
    expect(resolveItemRate({ ...base, rates: two }, item, 'veh-p')?.rateSantim).toBe(20);
  });
  it('applies tiers to the whole quantity', () => {
    const tiered = (tiers: any[]) => ({ ...base, rates: [rate('t', 'mat-sand', null, 100, { tiers })] });
    const q = (n: number) => ({ materialCategoryId: 'mat-sand', unitId: 'unit-m3', quantity: n });
    expect(resolveItemRate(tiered([{ minQty: 0, maxQty: 99, rateSantim: 100 }, { minQty: 100, maxQty: 499, rateSantim: 90 }, { minQty: 500, maxQty: null, rateSantim: 80 }]), q(100), 'v')?.rateSantim).toBe(90);
    expect(resolveItemRate(tiered([{ minQty: 0, maxQty: null, rateSantim: 100 }, { minQty: 50, maxQty: null, rateSantim: 70 }]), q(60), 'v')?.rateSantim).toBe(70);
    expect(resolveItemRate(tiered([{ minQty: 100, maxQty: null, rateSantim: 90 }]), q(10), 'v')?.rateSantim).toBe(100);
  });
});
