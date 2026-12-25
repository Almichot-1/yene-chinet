import { z } from 'zod';
import { docTypeSchema, sideSchema } from '../../common/enums';
import { vehicleSchema } from '../driver/driver.dto';

export const agentOnlineSchema = z.object({ lat: z.coerce.number().min(-90).max(90).optional(), lng: z.coerce.number().min(-180).max(180).optional() }).default({});
export const createTaskSchema = z.object({
  driverFullName: z.string().trim().min(2).max(120),
  driverPhone: z.string().min(9).max(20),
  notes: z.string().max(1000).optional(),
});
export const adminCreateTaskSchema = z
  .object({
    driverId: z.string().uuid().optional(),
    driverFullName: z.string().trim().min(2).max(120).optional(),
    driverPhone: z.string().min(9).max(20).optional(),
    notes: z.string().max(1000).optional(),
  })
  .refine((v) => !!v.driverId || (!!v.driverFullName && !!v.driverPhone), { message: 'driverId or driverFullName + driverPhone is required' });
export const visitSchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  notes: z.string().max(2000).optional(),
  visitedAt: z.coerce.date().optional(),
});
export const taskDocumentSchema = z.object({
  type: docTypeSchema,
  side: sideSchema,
  fileKey: z.string().min(5).max(300),
  vehicleId: z.string().uuid().optional().nullable(),
  expiresAt: z.coerce.date().optional(),
});
export const taskVehicleSchema = vehicleSchema.omit({ registrationFileKey: true, ownershipFileKey: true, insuranceFileKey: true, insuranceExpiresAt: true });
export const submitTaskSchema = z.object({ vehicleId: z.string().uuid().optional(), notes: z.string().max(1000).optional() }).default({});
export const agentDocumentSchema = z.object({ type: z.enum(['NATIONAL_ID', 'OTHER']), side: sideSchema, fileKey: z.string().min(5).max(300) });
export const withdrawalSchema = z.object({
  amountSantim: z.coerce.number().int().positive(),
  method: z.enum(['bank_transfer', 'mobile_money', 'BANK_TRANSFER', 'MOBILE_MONEY']),
  accountNumber: z.string().max(60).optional(),
  accountHolder: z.string().max(120).optional(),
  bankName: z.string().max(120).optional(),
  phone: z.string().max(20).optional(),
});
export const createAgentSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().min(9).max(20),
  email: z.string().email().optional().nullable(),
  territory: z
    .object({ name: z.string().min(2), city: z.string().optional(), region: z.string().optional(), centerLat: z.number().optional(), centerLng: z.number().optional(), radiusKm: z.number().positive().optional() })
    .optional(),
});
export const agentStatusSchema = z.object({
  status: z.preprocess((v) => (typeof v === 'string' ? v.toUpperCase() : v), z.enum(['ACTIVE', 'SUSPENDED', 'BLOCKED', 'PENDING'])),
  reason: z.string().max(500).optional(),
});
export const territorySchema = z.object({
  name: z.string().trim().min(2).max(120),
  city: z.string().max(60).optional(),
  region: z.string().max(60).optional(),
  centerLat: z.coerce.number().min(-90).max(90).optional(),
  centerLng: z.coerce.number().min(-180).max(180).optional(),
  radiusKm: z.coerce.number().positive().max(500).optional(),
});
