import { z } from 'zod';
import { quoteItemSchema, servicesSchema } from '../pricing/pricing.dto';

const optionalText = (max: number) =>
  z.preprocess((v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v), z.string().max(max).nullable()).optional();

/** Location as the old apps send it (pickup / destination). */
export const locationSchema = z.object({
  label: optionalText(120),
  addressLine1: optionalText(255),
  addressLine2: optionalText(255),
  city: optionalText(120),
  region: optionalText(120),
  country: optionalText(120),
  postalCode: optionalText(32),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
export type LocationInput = z.infer<typeof locationSchema>;

const dateish = z.preprocess((v) => (v === '' || v === null || v === undefined ? undefined : v), z.coerce.date().optional());

const orderFields = {
  cargoType: z.string().trim().min(2).max(120),
  cargoDescription: optionalText(500),
  truckType: z.string().trim().max(32).nullish(),
  vehicleCategory: z.string().trim().min(1).max(32).nullish(),
  deliveryUrgency: optionalText(50),
  scheduleType: z.enum(['instant', 'scheduled']).default('instant'),
  pickupSchedule: dateish,
  pickupWindowEnd: dateish,
  weightKg: z.number().positive().nullish(),
  volumeM3: z.number().positive().nullish(),
  fragile: z.boolean().optional(),
  requiresLiftgate: z.boolean().optional(),
  /** storage-kit file keys from POST /orders/photos/upload-url (old absolute URLs still accepted) */
  cargoPhotos: z.array(z.string().trim().min(1).max(1024)).max(10).optional(),
  items: z.array(quoteItemSchema).min(1).max(50).optional(),
  services: servicesSchema.nullish(),
  roadCondition: z.string().trim().max(64).nullish(),
  seasonal: z.boolean().nullish(),
  discountSantim: z.number().int().nonnegative().nullish(),
  vehicleCapacityKg: z.number().positive().nullish(),
  vehicleCapacityM3: z.number().positive().nullish(),
  pickup: locationSchema,
  destination: locationSchema,
};

/** POST /orders — create draft order and get a quote in one call. */
export const createOrderSchema = z
  .object(orderFields)
  .passthrough()
  .superRefine((d, ctx) => {
    if (d.scheduleType === 'scheduled' && !d.pickupSchedule) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['pickupSchedule'], message: "pickupSchedule is required when scheduleType is 'scheduled'" });
    }
  });
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

/** PATCH /orders/:id — edit while DRAFT or QUOTED; a new quote is made. */
export const updateOrderSchema = z.object(orderFields).partial().passthrough();
export type UpdateOrderInput = z.infer<typeof updateOrderSchema>;

export const cancelOrderSchema = z.object({ reason: z.string().trim().min(1).max(500).optional() }).default({});
export const adminCancelSchema = z.object({ reason: z.string().trim().min(3).max(500) });
export const confirmSchema = z.object({ note: z.string().trim().max(500).optional() }).passthrough().default({});
export const counterOfferSchema = z.object({ amountSantim: z.number().int().positive(), note: z.string().trim().max(300).optional() });
export const uploadUrlSchema = z.object({
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  sizeBytes: z.number().int().positive(),
});

export const listQuerySchema = z.object({
  status: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminListQuerySchema = listQuerySchema.extend({
  cargoType: z.string().optional(),
  search: z.string().optional(),
  q: z.string().optional(),
  customerId: z.string().uuid().optional(),
  driverId: z.string().uuid().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export const assignSchema = z.object({ driverId: z.string().uuid(), truckId: z.string().uuid().nullish(), orgId: z.string().uuid() });
export const internalCancelSchema = z.object({ reason: z.string().trim().min(1).max(500), actorId: z.string().uuid().optional(), actorRole: z.string().optional() });
