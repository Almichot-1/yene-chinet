import { z } from 'zod';
import { approvalStatusSchema, docTypeSchema, sideSchema, vehicleStatusSchema } from '../../common/enums';

const lat = z.coerce.number().min(-90).max(90);
const lng = z.coerce.number().min(-180).max(180);

export const updateMeSchema = z.object({
  nationalIdNumber: z.string().trim().min(3).max(50).nullable().optional(),
  licenseNumber: z.string().trim().min(3).max(50).nullable().optional(),
  languages: z.array(z.enum(['en', 'am', 'om', 'ti'])).max(4).optional(),
  preferredLanguage: z.enum(['en', 'am', 'om', 'ti']).nullable().optional(),
  activeVehicleId: z.string().uuid().nullable().optional(),
  profilePhotoKey: z.string().max(300).nullable().optional(),
});

export const vehicleSchema = z.object({
  plateNumber: z.string().trim().min(2).max(20),
  vehicleType: z.string().optional().nullable(),
  /** Old apps send `vehicleCategory` (catalog code) or `vehicleCategoryCode`. */
  vehicleCategoryCode: z.string().optional().nullable(),
  vehicleCategory: z.string().optional().nullable(),
  vin: z.string().trim().max(40).optional().nullable(),
  brand: z.string().trim().max(60).optional().nullable(),
  model: z.string().trim().max(60).optional().nullable(),
  year: z.coerce.number().int().min(1950).max(2100).optional().nullable(),
  capacityKg: z.coerce.number().positive(),
  capacityM3: z.coerce.number().positive().optional().nullable(),
  imageKey: z.string().max(300).optional().nullable(),
  makeActive: z.boolean().optional(),
  /** Optional documents uploaded beforehand (storage-kit keys); opens the vehicle KYC cases. */
  registrationFileKey: z.string().max(300).optional(),
  ownershipFileKey: z.string().max(300).optional(),
  insuranceFileKey: z.string().max(300).optional(),
  insuranceExpiresAt: z.coerce.date().optional(),
});

export const vehicleUpdateSchema = vehicleSchema
  .omit({ registrationFileKey: true, ownershipFileKey: true, insuranceFileKey: true, insuranceExpiresAt: true })
  .partial()
  .extend({ status: vehicleStatusSchema.optional() });

export const uploadUrlSchema = z.object({
  contentType: z.string().min(3),
  sizeBytes: z.coerce.number().int().positive(),
  type: docTypeSchema.optional(),
});

export const linkDocumentSchema = z.object({
  type: docTypeSchema,
  side: sideSchema,
  fileKey: z.string().min(5).max(300),
  vehicleId: z.string().uuid().optional().nullable(),
  issuedAt: z.coerce.date().optional(),
  expiresAt: z.coerce.date().optional(),
});

export const onlineSchema = z.object({ lat, lng, heading: z.coerce.number().optional(), speed: z.coerce.number().optional() });
export const locationSchema = z.object({
  lat,
  lng,
  heading: z.coerce.number().optional(),
  speed: z.coerce.number().optional(),
  accuracy: z.coerce.number().optional(),
  at: z.string().datetime().optional(),
});

export const nearbySchema = z.object({ lat, lng, radiusKm: z.coerce.number().positive().max(50).default(10) });

export const adminUpdateDriverSchema = z.object({
  isEligibleForMatching: z.boolean().optional(),
  penaltyBalanceSantim: z.coerce.number().int().min(0).optional(),
  orgId: z.string().uuid().nullable().optional(),
  organizationId: z.string().uuid().nullable().optional(),
  approvalStatus: approvalStatusSchema.optional(),
  activeDispute: z.boolean().optional(),
  reason: z.string().max(500).optional(),
});

export const vehicleStatusBodySchema = z.object({ status: vehicleStatusSchema, reason: z.string().max(500).optional() });
