import type { CapacityResult, CatalogSnapshot, MinimumVolumeEnforcement, QuoteItemInput } from '../pricing.types';

/** Physical quantities (kg, m3) are not money; they keep 2-decimal rounding like the old code. */
export const round2 = (value: number): number => {
  if (!Number.isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  return sign * (Math.round((Math.abs(value) + Number.EPSILON) * 100) / 100);
};

export interface CapacityLimits {
  maxWeightKg?: number | null;
  maxVolumeM3?: number | null;
  minimumVolumeM3?: number | null;
  minimumVolumeEnforcement?: MinimumVolumeEnforcement;
}

/**
 * Vehicle capacity check (design 5.7 pricing rule 2: a vehicle can be used only if weight
 * and volume fit). Ported unchanged from the old capacity.service.ts.
 */
export const checkCapacity = (items: QuoteItemInput[], catalog: CatalogSnapshot, limits: CapacityLimits): CapacityResult => {
  const materials = new Map(catalog.materials.map((m) => [m.id, m]));
  const unknownConversions: string[] = [];
  let weightKg = 0;
  let volumeM3 = 0;

  for (const item of items) {
    const material = materials.get(item.materialCategoryId);
    if (!material) {
      unknownConversions.push(item.materialCategoryId);
      continue;
    }
    const conversion = material.units.find((u) => u.unitId === item.unitId);
    if (!conversion) {
      unknownConversions.push(`${material.name}/${item.unitId}`);
      continue;
    }
    weightKg += conversion.kgPerUnit * item.quantity;
    volumeM3 += conversion.m3PerUnit * item.quantity;
  }
  weightKg = round2(weightKg);
  volumeM3 = round2(volumeM3);

  const maxWeightKg = limits.maxWeightKg ?? null;
  const maxVolumeM3 = limits.maxVolumeM3 ?? null;
  const minimumVolumeM3 = limits.minimumVolumeM3 ?? null;
  const minimumVolumeEnforcement = limits.minimumVolumeEnforcement ?? 'BLOCK';
  const reasons: string[] = [];
  const warnings: string[] = [];

  if (maxWeightKg !== null && weightKg > maxWeightKg) {
    reasons.push(`Total weight ${weightKg} kg exceeds vehicle capacity ${maxWeightKg} kg`);
  }
  if (maxVolumeM3 !== null && volumeM3 > maxVolumeM3) {
    reasons.push(`Total volume ${volumeM3} m3 exceeds vehicle capacity ${maxVolumeM3} m3`);
  }
  const belowMinimum = minimumVolumeM3 !== null && volumeM3 < minimumVolumeM3;
  if (belowMinimum && minimumVolumeEnforcement !== 'OFF') {
    const message = `Total volume ${volumeM3} m3 is below the minimum ${minimumVolumeM3} m3 required for this vehicle`;
    if (unknownConversions.length > 0) {
      warnings.push(`${message}. The minimum could not be fully verified because some items are missing conversions`);
    } else if (minimumVolumeEnforcement === 'BLOCK') {
      reasons.push(message);
    } else {
      warnings.push(message);
    }
  }

  return {
    weightKg,
    volumeM3,
    maxWeightKg,
    maxVolumeM3,
    minimumVolumeM3,
    minimumVolumeEnforcement,
    belowMinimum,
    minimumVolumeBlocked: belowMinimum && minimumVolumeEnforcement === 'BLOCK' && unknownConversions.length === 0,
    fits: reasons.length === 0,
    reasons,
    warnings,
    unknownConversions,
  };
};
