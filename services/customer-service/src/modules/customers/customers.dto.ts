import { z } from 'zod';

const lat = z.coerce.number().min(-90).max(90);
const lng = z.coerce.number().min(-180).max(180);
const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

export const addressSchema = z.object({
  label: z.string().trim().max(100).nullable().optional(),
  addressLine1: z.string().trim().min(1, 'Address is required').max(300),
  addressLine2: z.string().trim().max(300).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(),
  region: z.string().trim().max(100).nullable().optional(),
  country: z.string().trim().max(100).default('Ethiopia'),
  postalCode: z.string().trim().max(20).nullable().optional(),
  latitude: lat,
  longitude: lng,
  makeDefault: z.boolean().optional(),
});
export type AddressInput = z.infer<typeof addressSchema>;

export const addressPatchSchema = addressSchema.partial().omit({ makeDefault: true }).extend({ makeDefault: z.boolean().optional() });

/**
 * PATCH /customers/me — replaces old PATCH /users/me for customers.
 * The old nested shape `{ profile: { fullName, email, preferredLanguage }, address, notificationsEnabled }`
 * is still accepted.
 */
export const updateMeSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    email: z.preprocess(emptyToUndefined, z.string().trim().toLowerCase().email().nullable().optional()),
    preferredLanguage: z.enum(['en', 'am', 'om', 'ti']).optional(),
    notificationsEnabled: z.boolean().optional(),
    companyName: z.string().trim().max(200).nullable().optional(),
    tinNumber: z.string().trim().max(50).nullable().optional(),
    photoKey: z.string().trim().max(500).nullable().optional(),
    /** null removes the default address (old `address: null`). */
    defaultAddress: addressSchema.omit({ makeDefault: true }).nullable().optional(),
    profile: z
      .object({
        fullName: z.string().trim().min(2).max(120).optional(),
        email: z.preprocess(emptyToUndefined, z.string().trim().toLowerCase().email().nullable().optional()),
        preferredLanguage: z.string().trim().max(10).optional(),
      })
      .optional(),
    address: addressSchema.omit({ makeDefault: true }).partial().nullable().optional(),
  })
  .strict();
export type UpdateMeInput = z.infer<typeof updateMeSchema>;

export const photoUploadSchema = z.object({
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  sizeBytes: z.coerce.number().int().positive(),
});

export const photoSetSchema = z.object({ fileKey: z.string().min(3).max(500) });

export const contactSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(7).max(20),
  relation: z.string().trim().max(60).optional().nullable(),
});

export const preferredDriverSchema = z.object({ driverId: z.string().uuid() });
