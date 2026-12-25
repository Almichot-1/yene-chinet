import { quote, PricingEngineError } from '../../src/modules/pricing/engine/pricing.engine';
import type { CatalogSnapshot } from '../../src/modules/pricing/pricing.types';
import { workedExampleSnapshot as snap } from './fixtures';

const sum = (b: any) => b.subtotalSantim + b.vatSantim + b.platformFeeSantim + b.roundingSantim;

describe('Pricing engine — old spec §9 worked examples (santim)', () => {
  it('Pick-up worked example: 1,450 ETB reference, 1,740 ETB total', () => {
    const r = quote({ vehicleCategory: 'PICKUP', distanceKm: 12, items: [{ materialCategoryId: 'mat-sand', unitId: 'unit-m3', quantity: 1 }] }, snap);
    expect(r.status).toBe('OK');
    expect(r.breakdown.baseSantim).toBe(100000);
    expect(r.breakdown.distanceSantim).toBe(30000);
    expect(r.breakdown.items[0].lineTotalSantim).toBe(15000);
    expect(r.breakdown.servicesSantim).toBe(0);
    expect(r.breakdown.adjustmentsSantim).toBe(0);
    expect(r.breakdown.subtotalSantim).toBe(145000);
    expect(r.breakdown.vatSantim).toBe(21750);
    expect(r.breakdown.platformFeeSantim).toBe(7250);
    expect(r.breakdown.totalSantim).toBe(174000);
    expect(r.breakdown.roundingSantim).toBe(0);
  });

  it('Isuzu worked example (3,040 ETB reference)', () => {
    const r = quote({ vehicleCategory: 'ISUZU', distanceKm: 12, roadCondition: 'mixed road', items: [{ materialCategoryId: 'mat-sand', unitId: 'unit-m3', quantity: 1 }] }, snap);
    expect(r.breakdown.baseSantim).toBe(200000);
    expect(r.breakdown.distanceSantim).toBe(54000);
    expect(r.breakdown.items[0].lineTotalSantim).toBe(30000);
    expect(r.breakdown.adjustmentsSantim).toBe(20000);
    expect(r.breakdown.subtotalSantim).toBe(304000);
  });

  it('Sino Truck worked example (7,180 ETB reference)', () => {
    const r = quote({ vehicleCategory: 'SINO_TRUCK', distanceKm: 12, roadCondition: 'mixed road sino', items: [{ materialCategoryId: 'mat-sand', unitId: 'unit-m3', quantity: 1 }] }, snap);
    expect(r.breakdown.distanceSantim).toBe(108000);
    expect(r.breakdown.items[0].lineTotalSantim).toBe(60000);
    expect(r.breakdown.adjustmentsSantim).toBe(50000);
    expect(r.breakdown.subtotalSantim).toBe(718000);
  });

  it('Mixed load on Isuzu (3,340 ETB reference)', () => {
    const r = quote(
      {
        vehicleCategory: 'ISUZU',
        distanceKm: 12,
        roadCondition: 'mixed road',
        items: [
          { materialCategoryId: 'mat-river-sand', unitId: 'unit-m3', quantity: 3 },
          { materialCategoryId: 'mat-cement', unitId: 'unit-bag', quantity: 50 },
        ],
      },
      snap,
    );
    expect(r.breakdown.items[0].lineTotalSantim).toBe(30000);
    expect(r.breakdown.items[1].lineTotalSantim).toBe(30000);
    expect(r.breakdown.subtotalSantim).toBe(334000);
  });
});

describe('Pricing engine — inheritance, tiers, capacity, minimum', () => {
  it('applies the quantity tier', () => {
    const r = quote({ vehicleCategory: 'ISUZU', distanceKm: 0, items: [{ materialCategoryId: 'mat-cement', unitId: 'unit-bag', quantity: 120 }] }, snap);
    expect(r.breakdown.items[0].appliedRateSantim).toBe(500);
    expect(r.breakdown.items[0].lineTotalSantim).toBe(60000);
  });

  it('uses the sub-category rate for all vehicles', () => {
    const r = quote({ vehicleCategory: 'PICKUP', distanceKm: 0, items: [{ materialCategoryId: 'mat-river-sand', unitId: 'unit-m3', quantity: 2 }] }, snap);
    expect(r.breakdown.items[0].appliedRateSantim).toBe(10000);
    expect(r.breakdown.items[0].rateSource).toBe('SUBCATEGORY_ALL');
  });

  it('returns CAPACITY_EXCEEDED when the load does not fit', () => {
    const r = quote({ vehicleCategory: 'PICKUP', distanceKm: 10, items: [{ materialCategoryId: 'mat-sand', unitId: 'unit-m3', quantity: 5 }] }, snap);
    expect(r.status).toBe('CAPACITY_EXCEEDED');
    expect(r.capacity?.fits).toBe(false);
    expect(r.confidence).toBe('LOW');
  });

  it('returns CAPACITY_BELOW_MINIMUM under a BLOCK minimum', () => {
    const s: CatalogSnapshot = { ...snap, vehicles: snap.vehicles.map((v) => (v.code === 'SINO_TRUCK' ? { ...v, minimumVolumeM3: 12 } : v)) };
    const r = quote({ vehicleCategory: 'SINO_TRUCK', distanceKm: 10, items: [{ materialCategoryId: 'mat-sand', unitId: 'unit-m3', quantity: 8 }] }, s);
    expect(r.status).toBe('CAPACITY_BELOW_MINIMUM');
    expect(r.capacity?.minimumVolumeBlocked).toBe(true);
    expect(r.warnings.join(' ')).toContain('below the minimum 12 m3');
  });

  it('returns OK with a warning under a WARN minimum', () => {
    const s: CatalogSnapshot = { ...snap, vehicles: snap.vehicles.map((v) => (v.code === 'SINO_TRUCK' ? { ...v, minimumVolumeM3: 12, minimumVolumeEnforcement: 'WARN' } : v)) };
    const r = quote({ vehicleCategory: 'SINO_TRUCK', distanceKm: 10, items: [{ materialCategoryId: 'mat-sand', unitId: 'unit-m3', quantity: 8 }] }, s);
    expect(r.status).toBe('OK');
    expect(r.capacity?.minimumVolumeBlocked).toBe(false);
  });

  it('floors at the vehicle minimum fare', () => {
    const r = quote({ vehicleCategory: 'PICKUP', distanceKm: 0, discountSantim: 50000, items: [{ materialCategoryId: 'mat-river-sand', unitId: 'unit-m3', quantity: 1 }] }, snap);
    expect(r.breakdown.minimumApplied).toBe(true);
    expect(r.breakdown.subtotalSantim).toBe(100000);
  });

  it('flags MANUAL_REVIEW when an item has no rate', () => {
    const r = quote({ vehicleCategory: 'PICKUP', distanceKm: 5, items: [{ materialCategoryId: 'mat-unknown', unitId: 'unit-m3', quantity: 1 }] }, snap);
    expect(r.status).toBe('MANUAL_REVIEW');
    expect(r.breakdown.items[0].rateSource).toBe('MANUAL_REVIEW');
  });

  it('adds service surcharges (fragile + liftgate)', () => {
    const r = quote({ vehicleCategory: 'PICKUP', distanceKm: 0, fragile: true, requiresLiftgate: true, items: [{ materialCategoryId: 'mat-sand', unitId: 'unit-m3', quantity: 1 }] }, snap);
    expect(r.breakdown.servicesSantim).toBe(55000);
  });

  it('maps the old truck enum to a catalog vehicle', () => {
    const s: CatalogSnapshot = { ...snap, vehicles: [...snap.vehicles, { ...snap.vehicles[1], id: 'veh-van', code: 'VAN', name: 'Van' }] };
    expect(quote({ truckType: 'MINI_TRUCK', distanceKm: 0, items: [] }, s).vehicleCategory?.code).toBe('VAN');
  });

  it('rejects unknown vehicles and missing vehicles', () => {
    expect(() => quote({ vehicleCategory: 'ROCKET', items: [] }, snap)).toThrow(PricingEngineError);
    expect(() => quote({ items: [] }, snap)).toThrow(/vehicle category is required/);
  });
});

describe('Pricing engine — design rule 8 (round to nearest 1 ETB) and money invariants', () => {
  it('rounds the total to a whole ETB and the breakdown still adds up', () => {
    // 7 km * 25 ETB = 175 ETB; subtotal 1325 ETB -> VAT 198.75, fee 66.25 -> 1590.00
    // 3.3 km -> distance 82.50 ETB -> subtotal 1232.50 -> VAT 184.875 -> 184.88 rounded per percentOf
    const r = quote({ vehicleCategory: 'PICKUP', distanceKm: 3.3, items: [{ materialCategoryId: 'mat-sand', unitId: 'unit-m3', quantity: 1 }] }, snap);
    expect(r.breakdown.totalSantim % 100).toBe(0);
    expect(sum(r.breakdown)).toBe(r.breakdown.totalSantim);
    expect(Math.abs(r.breakdown.roundingSantim)).toBeLessThanOrEqual(50);
  });

  it('every amount is an integer number of santim', () => {
    const r = quote({ vehicleCategory: 'ISUZU', distanceKm: 17.37, seasonal: true, items: [{ materialCategoryId: 'mat-cement', unitId: 'unit-bag', quantity: 33 }] }, { ...snap, rules: { ...snap.rules, seasonalBps: 1250 } });
    for (const [k, v] of Object.entries(r.breakdown)) {
      if (typeof v === 'number') expect(Number.isInteger(v)).toBe(true);
      void k;
    }
    expect(r.breakdown.seasonalSantim).toBeGreaterThan(0);
  });

  it('is a pure function of input and catalog version', () => {
    const input = { vehicleCategory: 'ISUZU', distanceKm: 9, items: [{ materialCategoryId: 'mat-sand', unitId: 'unit-m3', quantity: 2 }] };
    expect(quote(input, snap, { now: 1 })).toEqual(quote(input, snap, { now: 1 }));
    expect(quote(input, snap).pricingVersion).toBe(1);
  });
});
