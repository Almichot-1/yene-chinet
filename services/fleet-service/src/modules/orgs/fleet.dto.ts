import { z } from 'zod';

export const updateOrgSchema = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  tinNumber: z.string().trim().max(50).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  email: z.string().trim().toLowerCase().email().nullable().optional(),
  addressLine: z.string().trim().max(300).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(),
  settings: z.record(z.unknown()).optional(),
});

export const inviteSchema = z.object({
  phone: z.string().trim().min(9).max(20).optional(),
  email: z.string().trim().email().optional(),
  memberRole: z.enum(['MANAGER', 'DISPATCHER', 'VIEWER']).default('MANAGER'),
});

export const attachDriverSchema = z
  .object({ driverId: z.string().uuid().optional(), phone: z.string().trim().min(9).optional() })
  .refine((v) => !!v.driverId || !!v.phone, { message: 'driverId or phone is required' });

const truckBase = {
  vehicleType: z.string().trim().min(2).max(40),
  vehicleCategoryCode: z.string().trim().max(40).nullable().optional(),
  capacityKg: z.coerce.number().positive(),
  capacityM3: z.coerce.number().positive().nullable().optional(),
  brand: z.string().trim().max(60).nullable().optional(),
  model: z.string().trim().max(60).nullable().optional(),
  year: z.coerce.number().int().min(1970).max(2100).nullable().optional(),
  assignedDriverId: z.string().uuid().nullable().optional(),
};

export const addTruckSchema = z.object({ plateNumber: z.string().trim().min(3).max(20), ...truckBase });
export const updateTruckSchema = z.object({
  ...Object.fromEntries(Object.entries(truckBase).map(([k, v]) => [k, (v as z.ZodTypeAny).optional()])),
  status: z.enum(['ACTIVE', 'INACTIVE', 'MAINTENANCE', 'RETIRED']).optional(),
}) as z.ZodType<Record<string, unknown>>;

export const assignSchema = z.object({
  orderId: z.string().uuid(),
  /** `driverUserId` is the old field name (fleet.controller assign). */
  driverId: z.string().uuid().optional(),
  driverUserId: z.string().uuid().optional(),
  truckId: z.string().uuid(),
}).refine((v) => !!(v.driverId ?? v.driverUserId), { message: 'driverId is required' });

export const verifySchema = z.object({ approve: z.boolean().default(true), reason: z.string().trim().max(500).optional() }).default({});
