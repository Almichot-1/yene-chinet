import { z } from 'zod';

export const KYC_TYPES = ['DRIVER_IDENTITY', 'DRIVER_LICENSE', 'VEHICLE_REGISTRATION', 'VEHICLE_INSURANCE', 'AGENT_IDENTITY', 'FLEET_ORG'] as const;

export const openCaseSchema = z
  .object({
    type: z.enum(KYC_TYPES),
    documentIds: z.array(z.string().uuid()).max(10).optional(),
    fileKeys: z.array(z.string().min(5).max(300)).max(10).optional(),
    vehicleId: z.string().uuid().optional().nullable(),
    notes: z.string().max(1000).optional(),
  })
  .refine((v) => (v.documentIds?.length ?? 0) + (v.fileKeys?.length ?? 0) > 0, { message: 'documentIds or fileKeys is required' });

/** Fleet opens org/truck cases on behalf of an organization (internal). */
export const internalOpenCaseSchema = z.object({
  type: z.enum(['FLEET_ORG', 'VEHICLE_REGISTRATION', 'VEHICLE_INSURANCE']),
  orgId: z.string().uuid(),
  openedBy: z.string().uuid(),
  fileKeys: z.array(z.string().min(5).max(300)).min(1).max(10),
  vehicleId: z.string().uuid().optional().nullable(),
  notes: z.string().max(1000).optional(),
});

export const approveSchema = z.object({ notes: z.string().max(1000).optional(), expiresAt: z.coerce.date().optional() }).default({});
export const rejectSchema = z.object({ reasonCode: z.string().min(2).max(60), notes: z.string().max(1000).optional() });
export const requestInfoSchema = z
  .object({ reasonCode: z.string().min(2).max(60).optional(), notes: z.string().max(1000).optional() })
  .refine((v) => !!v.reasonCode || !!v.notes, { message: 'reasonCode or notes is required' });
