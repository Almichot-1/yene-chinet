import { z } from 'zod';

const santim = z.number().int('must be integer santim').nonnegative();

export const quoteItemSchema = z.object({
  materialCategoryId: z.string().uuid('materialCategoryId must be a valid id'),
  unitId: z.string().uuid('unitId must be a valid id'),
  quantity: z.number().positive('quantity must be greater than zero'),
});

export const servicesSchema = z.union([z.array(z.string().trim().min(1)), z.record(z.string(), z.boolean())]);

export const pointSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

/** POST /quotes (replaces old POST /pricing/quote and POST /shipments/estimate-price). */
export const quoteRequestSchema = z.object({
  vehicleCategory: z.string().trim().min(1).nullish(),
  truckType: z.string().trim().min(1).nullish(),
  items: z.array(quoteItemSchema).max(50).default([]),
  /** Either a distance, or pickup + dropoff points (the server asks OSRM). */
  distanceKm: z.number().nonnegative().nullish(),
  pickup: pointSchema.nullish(),
  dropoff: pointSchema.nullish(),
  services: servicesSchema.nullish(),
  fragile: z.boolean().nullish(),
  requiresLiftgate: z.boolean().nullish(),
  roadCondition: z.string().trim().max(64).nullish(),
  seasonal: z.boolean().nullish(),
  discountSantim: santim.nullish(),
  vehicleCapacityKg: z.number().positive().nullish(),
  vehicleCapacityM3: z.number().positive().nullish(),
  /** Legacy no-items estimate inputs */
  weightKg: z.number().positive().nullish(),
  volumeM3: z.number().positive().nullish(),
  mode: z.enum(['fixed', 'auto']).nullish(),
});
export type QuoteRequest = z.infer<typeof quoteRequestSchema>;

// ----------------------------------------------------------------- admin catalog

export const adminVehicleCategorySchema = z
  .object({
    id: z.string().uuid().optional(),
    code: z.string().trim().min(1).max(32).transform((v) => v.toUpperCase()).optional(),
    name: z.string().trim().min(1).max(64),
    baseFareSantim: santim,
    minimumFareSantim: santim,
    perKmRateSantim: santim,
    defaultWeightKg: z.number().positive().nullish(),
    defaultVolumeM3: z.number().positive().nullish(),
    minimumVolumeM3: z.number().positive().nullish(),
    minimumVolumeEnforcement: z.enum(['BLOCK', 'WARN', 'OFF']).optional(),
    isActive: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
  })
  .refine((v) => !!v.id || !!v.code, { message: 'code is required when creating a vehicle category', path: ['code'] });

export const adminUnitSchema = z.object({
  id: z.string().uuid().optional(),
  code: z.string().trim().min(1).max(32).transform((v) => v.toUpperCase()).optional(),
  name: z.string().trim().min(1).max(64),
  symbol: z.string().trim().min(1).max(16),
  allowDecimals: z.boolean().default(true),
  isActive: z.boolean().optional(),
});

export const adminMaterialSchema = z.object({
  id: z.string().uuid().optional(),
  code: z.string().trim().min(1).max(64).transform((v) => v.toUpperCase()).optional(),
  name: z.string().trim().min(1).max(128),
  parentId: z.string().uuid().nullish(),
  defaultUnitId: z.string().uuid().nullish(),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
  units: z
    .array(
      z.object({
        unitId: z.string().uuid(),
        isDefault: z.boolean().optional(),
        kgPerUnit: z.number().nonnegative(),
        m3PerUnit: z.number().nonnegative(),
      }),
    )
    .optional(),
});

export const adminRateSchema = z.object({
  id: z.string().uuid().optional(),
  materialCategoryId: z.string().uuid(),
  unitId: z.string().uuid(),
  vehicleCategoryId: z.string().uuid().nullish(),
  rateSantim: santim,
  effectiveFrom: z.string().datetime().optional(),
  effectiveTo: z.string().datetime().nullish(),
  isActive: z.boolean().optional(),
  tiers: z.array(z.object({ minQty: z.number().nonnegative(), maxQty: z.number().nonnegative().nullish(), rateSantim: santim })).optional(),
});

/**
 * Trip rules (old /admin/pricing/trip-rules). Keys: vatRate, platformFeeRate, seasonalRate
 * (fractions, e.g. 0.15), returnDistanceChargeable (boolean), serviceFees and roadAdjustments
 * (objects of santim amounts).
 */
export const tripRuleKeys = ['vatRate', 'platformFeeRate', 'seasonalRate', 'returnDistanceChargeable', 'serviceFees', 'roadAdjustments'] as const;
export const adminTripRuleSchema = z.object({ key: z.enum(tripRuleKeys), value: z.any() });
export const adminTripRulesBatchSchema = z.object({ rules: z.record(z.string(), z.any()) });

export const adminVersionSchema = z.object({ notes: z.string().trim().max(255).optional() }).default({});
