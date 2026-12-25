import { z } from 'zod';

const storageKey = z.string().min(5).max(300);

export const positionSchema = z
  .object({ lat: z.coerce.number().min(-90).max(90).optional(), lng: z.coerce.number().min(-180).max(180).optional() })
  .optional()
  .default({});

export const pickupSchema = z.object({
  /** storage-kit keys returned by POST /trips/:id/uploads */
  photoIds: z.array(storageKey).min(1, 'At least one pickup photo is required').max(5),
  itemCheck: z.record(z.unknown()).or(z.array(z.unknown())).optional(),
  notes: z.string().max(1000).optional(),
});

export const deliverSchema = z.object({
  photoIds: z.array(storageKey).min(1, 'At least one delivery photo is required').max(5),
  receiverName: z.string().trim().min(1).max(120).optional(),
  signaturePhotoId: storageKey.optional(),
  notes: z.string().max(1000).optional(),
});

export const cancelSchema = z.object({ reason: z.string().trim().min(3, 'A reason is required').max(500) });

export const uploadSchema = z.object({
  contentType: z.string().min(3),
  sizeBytes: z.coerce.number().int().positive(),
  purpose: z.enum(['PICKUP', 'DELIVERY', 'SIGNATURE']).optional(),
});

export const locationSchema = z.object({
  points: z
    .array(
      z.object({
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        heading: z.number().min(0).max(360).nullable().optional(),
        speedKmh: z.number().min(0).max(300).nullable().optional(),
        accuracy: z.number().min(0).nullable().optional(),
        recordedAt: z.string().datetime().optional(),
      }),
    )
    .min(1)
    .max(200),
});

export const confirmationSchema = z.object({
  stage: z.enum(['PICKUP', 'DELIVERY']),
  by: z.enum(['CUSTOMER', 'ADMIN']).default('CUSTOMER'),
  actorId: z.string().uuid().optional(),
});

export const internalCancelSchema = z.object({
  reason: z.string().trim().min(3).max(500),
  actorId: z.string().uuid().optional(),
  actorRole: z.string().default('ADMIN'),
});
