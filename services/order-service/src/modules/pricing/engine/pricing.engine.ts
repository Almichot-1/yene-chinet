import { percentOf, roundToWholeEtb } from '@yc/contracts';
import type { CatalogSnapshot, CatalogVehicle, QuoteBreakdown, QuoteInput, QuoteLine, QuoteResult } from '../pricing.types';
import { LEGACY_TRUCK_TO_CATEGORY } from '../pricing.types';
import { checkCapacity } from './capacity';
import { resolveItemRate } from './rate-resolver';

export class PricingEngineError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'PricingEngineError';
    Object.setPrototypeOf(this, PricingEngineError.prototype);
  }
}

export const resolveVehicle = (input: Pick<QuoteInput, 'vehicleCategory' | 'truckType'>, catalog: CatalogSnapshot): CatalogVehicle => {
  const requested = input.vehicleCategory?.trim().toUpperCase();
  const mapped =
    requested || (input.truckType ? LEGACY_TRUCK_TO_CATEGORY[input.truckType.trim().toUpperCase()] ?? input.truckType.trim().toUpperCase() : undefined);
  if (!mapped) throw new PricingEngineError('VEHICLE_REQUIRED', 'A vehicle category is required to price this trip');
  const vehicle = catalog.vehicles.find((v) => v.code === mapped && v.isActive);
  if (!vehicle) throw new PricingEngineError('VEHICLE_UNAVAILABLE', `Unknown or inactive vehicle category: ${mapped}`);
  return vehicle;
};

const collectServices = (input: QuoteInput): Set<string> => {
  const requested = new Set<string>();
  if (Array.isArray(input.services)) {
    input.services.forEach((s) => requested.add(s.toLowerCase()));
  } else if (input.services) {
    Object.entries(input.services).forEach(([s, enabled]) => {
      if (enabled) requested.add(s.toLowerCase());
    });
  }
  if (input.fragile) requested.add('fragile');
  if (input.requiresLiftgate) requested.add('liftgate');
  return requested;
};

/**
 * Pure quote function: same input + same catalog version = same result (design 5.7).
 * Order of the design pricing rule, implemented with the old engine's logic:
 *  1. material category, then exact material (rate inheritance)
 *  2. vehicle capacity limit
 *  3. base rate plus distance (old rule: per-km rate)
 *  4. item rate per unit
 *  5. quantity tier
 *  6. surcharges: services (fragile, liftgate, loading...), road condition, seasonal, discount; minimum fare
 *  7. VAT and platform fee percentage
 *  8. round the total to the nearest 1 ETB (difference shown as `roundingSantim`)
 */
export const quote = (input: QuoteInput, catalog: CatalogSnapshot, opts: { distanceEstimated?: boolean; now?: number } = {}): QuoteResult => {
  const vehicle = resolveVehicle(input, catalog);
  const capacity = checkCapacity(input.items, catalog, {
    maxWeightKg: input.vehicleCapacityKg ?? vehicle.defaultWeightKg,
    maxVolumeM3: input.vehicleCapacityM3 ?? vehicle.defaultVolumeM3,
    minimumVolumeM3: vehicle.minimumVolumeM3,
    minimumVolumeEnforcement: vehicle.minimumVolumeEnforcement,
  });

  const warnings: string[] = [];
  let manualReview = false;

  const lines: QuoteLine[] = input.items.map((item) => {
    const material = catalog.materials.find((m) => m.id === item.materialCategoryId);
    const unit = catalog.units.find((u) => u.id === item.unitId);
    const resolved = resolveItemRate(catalog, item, vehicle.id, opts.now);
    if (!resolved) {
      manualReview = true;
      return {
        materialCategoryId: item.materialCategoryId,
        materialName: material?.name ?? item.materialCategoryId,
        unitId: item.unitId,
        unitCode: unit?.code ?? item.unitId,
        quantity: item.quantity,
        appliedRateSantim: null,
        lineTotalSantim: null,
        rateSource: 'MANUAL_REVIEW',
      };
    }
    return {
      materialCategoryId: item.materialCategoryId,
      materialName: material?.name ?? item.materialCategoryId,
      unitId: item.unitId,
      unitCode: unit?.code ?? item.unitId,
      quantity: item.quantity,
      appliedRateSantim: resolved.rateSantim,
      lineTotalSantim: Math.round(item.quantity * resolved.rateSantim),
      rateSource: resolved.source,
    };
  });

  const itemsSantim = lines.reduce((sum, l) => sum + (l.lineTotalSantim ?? 0), 0);
  const distanceKm = Math.max(0, input.distanceKm ?? 0);
  const distanceSantim = Math.round(distanceKm * vehicle.perKmRateSantim);
  const servicesSantim = [...collectServices(input)].reduce((sum, s) => sum + (catalog.rules.serviceFeesSantim[s] ?? 0), 0);
  const road = input.roadCondition?.trim();
  const adjustmentsSantim = road ? catalog.rules.roadAdjustmentsSantim[road] ?? 0 : 0;
  const preSeasonal = vehicle.baseFareSantim + distanceSantim + itemsSantim + servicesSantim + adjustmentsSantim;
  const seasonalSantim = input.seasonal && catalog.rules.seasonalBps > 0 ? percentOf(preSeasonal, catalog.rules.seasonalBps) : 0;
  const discountsSantim = Math.max(0, Math.round(input.discountSantim ?? 0));
  const raw = preSeasonal + seasonalSantim - discountsSantim;
  const minimumApplied = raw < vehicle.minimumFareSantim;
  const subtotalSantim = Math.max(vehicle.minimumFareSantim, raw);
  const vatSantim = percentOf(subtotalSantim, catalog.rules.vatBps);
  const platformFeeSantim = percentOf(subtotalSantim, catalog.rules.platformFeeBps);
  const exact = subtotalSantim + vatSantim + platformFeeSantim;
  const totalSantim = roundToWholeEtb(exact);
  const roundingSantim = totalSantim - exact;

  if (manualReview) warnings.push('Some items have no configured rate; the estimate is provisional.');
  if (capacity.unknownConversions.length) warnings.push('Some items are missing weight/volume conversions; the capacity check is incomplete.');
  if (capacity.warnings.length) warnings.push(...capacity.warnings);
  if (!capacity.fits) warnings.push(...capacity.reasons);

  const status = !capacity.fits
    ? capacity.minimumVolumeBlocked
      ? 'CAPACITY_BELOW_MINIMUM'
      : 'CAPACITY_EXCEEDED'
    : manualReview || capacity.unknownConversions.length > 0
      ? 'MANUAL_REVIEW'
      : 'OK';

  const breakdown: QuoteBreakdown = {
    baseSantim: vehicle.baseFareSantim,
    distanceSantim,
    items: lines,
    itemsSantim,
    servicesSantim,
    adjustmentsSantim,
    seasonalSantim,
    discountsSantim,
    subtotalSantim,
    minimumApplied,
    vatSantim,
    platformFeeSantim,
    roundingSantim,
    totalSantim,
  };

  return {
    status,
    currency: 'ETB',
    pricingVersion: catalog.version,
    pricingVersionId: catalog.versionId,
    vehicleCategory: { id: vehicle.id, code: vehicle.code, name: vehicle.name },
    distanceKm,
    distanceEstimated: !!opts.distanceEstimated,
    breakdown,
    capacity,
    warnings,
    confidence: status === 'OK' ? 'HIGH' : 'LOW',
  };
};
