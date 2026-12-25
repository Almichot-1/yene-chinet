/**
 * Pricing types (ported from the old src/modules/pricing/types/pricing.types.ts).
 * Every money value is integer santim; every percentage is basis points (1500 = 15%).
 */

export type RateSourceCode =
  | 'SUBCATEGORY_VEHICLE'
  | 'SUBCATEGORY_ALL'
  | 'CATEGORY_VEHICLE'
  | 'CATEGORY_ALL'
  | 'MANUAL_REVIEW';

export type MinimumVolumeEnforcement = 'BLOCK' | 'WARN' | 'OFF';

export const CatalogAuditAction = {
  CREATE: 'CREATE',
  UPDATE: 'UPDATE',
  DELETE: 'DELETE',
  PUBLISH: 'PUBLISH',
  RETIRE: 'RETIRE',
} as const;
export type CatalogAuditAction = (typeof CatalogAuditAction)[keyof typeof CatalogAuditAction];

export interface CatalogVehicle {
  id: string;
  code: string;
  name: string;
  baseFareSantim: number;
  minimumFareSantim: number;
  perKmRateSantim: number;
  defaultWeightKg: number | null;
  defaultVolumeM3: number | null;
  minimumVolumeM3: number | null;
  minimumVolumeEnforcement: MinimumVolumeEnforcement;
  isActive: boolean;
  sortOrder: number;
}

export interface CatalogUnit {
  id: string;
  code: string;
  name: string;
  symbol: string;
  allowDecimals: boolean;
}

export interface CatalogMaterialUnit {
  unitId: string;
  unitCode: string;
  isDefault: boolean;
  kgPerUnit: number;
  m3PerUnit: number;
}

export interface CatalogMaterial {
  id: string;
  parentId: string | null;
  code: string;
  name: string;
  isActive: boolean;
  defaultUnitId: string | null;
  units: CatalogMaterialUnit[];
}

export interface CatalogRateTier {
  minQty: number;
  maxQty: number | null;
  rateSantim: number;
}

export interface CatalogRate {
  id: string;
  materialCategoryId: string;
  unitId: string;
  vehicleCategoryId: string | null;
  rateSantim: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
  tiers: CatalogRateTier[];
}

export interface CatalogRules {
  vatBps: number;
  platformFeeBps: number;
  returnDistanceChargeable: boolean;
  /** service code (fragile, liftgate, loading, ...) -> santim */
  serviceFeesSantim: Record<string, number>;
  /** road condition -> santim */
  roadAdjustmentsSantim: Record<string, number>;
  seasonalBps: number;
}

export interface CatalogSnapshot {
  versionId: string | null;
  version: number;
  vehicles: CatalogVehicle[];
  units: CatalogUnit[];
  materials: CatalogMaterial[];
  rates: CatalogRate[];
  rules: CatalogRules;
}

export interface QuoteItemInput {
  materialCategoryId: string;
  unitId: string;
  quantity: number;
}

export interface QuoteInput {
  vehicleCategory?: string | null;
  truckType?: string | null;
  items: QuoteItemInput[];
  distanceKm?: number | null;
  services?: string[] | Record<string, boolean> | null;
  fragile?: boolean | null;
  requiresLiftgate?: boolean | null;
  roadCondition?: string | null;
  seasonal?: boolean | null;
  discountSantim?: number | null;
  vehicleCapacityKg?: number | null;
  vehicleCapacityM3?: number | null;
  mode?: 'fixed' | 'auto' | null;
}

export type QuoteStatus = 'OK' | 'MANUAL_REVIEW' | 'CAPACITY_EXCEEDED' | 'CAPACITY_BELOW_MINIMUM';

export interface QuoteLine {
  materialCategoryId: string;
  materialName: string;
  unitId: string;
  unitCode: string;
  quantity: number;
  appliedRateSantim: number | null;
  lineTotalSantim: number | null;
  rateSource: RateSourceCode;
}

export interface CapacityResult {
  weightKg: number;
  volumeM3: number;
  maxWeightKg: number | null;
  maxVolumeM3: number | null;
  minimumVolumeM3: number | null;
  minimumVolumeEnforcement: MinimumVolumeEnforcement;
  belowMinimum: boolean;
  minimumVolumeBlocked: boolean;
  fits: boolean;
  reasons: string[];
  warnings: string[];
  unknownConversions: string[];
}

/**
 * Full breakdown. Invariant:
 *   subtotal = max(minimumFare, base + distance + items + services + adjustments + seasonal - discounts)
 *   total    = subtotal + vat + platformFee + rounding   (total is a whole ETB; design 5.7 rule 8)
 */
export interface QuoteBreakdown {
  baseSantim: number;
  distanceSantim: number;
  items: QuoteLine[];
  itemsSantim: number;
  servicesSantim: number;
  adjustmentsSantim: number;
  seasonalSantim: number;
  discountsSantim: number;
  subtotalSantim: number;
  minimumApplied: boolean;
  vatSantim: number;
  platformFeeSantim: number;
  roundingSantim: number;
  totalSantim: number;
}

export interface QuoteResult {
  status: QuoteStatus;
  currency: 'ETB';
  pricingVersion: number;
  pricingVersionId: string | null;
  vehicleCategory: { id: string; code: string; name: string } | null;
  distanceKm: number;
  distanceEstimated: boolean;
  breakdown: QuoteBreakdown;
  capacity: CapacityResult | null;
  warnings: string[];
  confidence: 'HIGH' | 'LOW';
  /** Low/high of comparable delivered orders (needs at least 3 samples). */
  range?: { lowSantim: number; highSantim: number; sampleSize: number } | null;
  /** true for the old no-items formula (estimate-price path). */
  legacy?: boolean;
}

export interface AutoQuoteResult {
  mode: 'auto';
  quotes: Array<{ vehicleCategory: CatalogVehicle; quote: QuoteResult }>;
}

export const DEFAULT_RULES: CatalogRules = {
  vatBps: 1500,
  platformFeeBps: 500,
  returnDistanceChargeable: false,
  serviceFeesSantim: { fragile: 30000, liftgate: 25000, loading: 0, unloading: 0 },
  roadAdjustmentsSantim: {},
  seasonalBps: 0,
};

/** Old truck enum -> catalog vehicle code (old LEGACY_TRUCK_TO_CATEGORY). */
export const LEGACY_TRUCK_TO_CATEGORY: Record<string, string> = {
  PICKUP: 'PICKUP',
  MINI_TRUCK: 'VAN',
  MEDIUM_TRUCK: 'ISUZU',
  HEAVY_TRUCK: 'SINO_TRUCK',
};
