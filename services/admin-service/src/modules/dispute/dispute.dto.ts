import { z } from 'zod';

export const openDisputeSchema = z
  .object({
    orderId: z.string().uuid().optional(),
    /** Old apps posted to /trips/:tripId/dispute; tripId alone is still accepted. */
    tripId: z.string().uuid().optional(),
    reason: z.string().trim().min(1).max(50).optional(),
    reasonCode: z.string().trim().min(1).max(50).optional(),
    note: z.string().trim().max(2000).optional(),
    description: z.string().trim().max(2000).optional(),
    evidenceFileIds: z.array(z.string().min(1).max(500)).max(10).optional(),
  })
  .refine((v) => !!v.orderId || !!v.tripId, { message: 'orderId is required' })
  .refine((v) => !!v.reason || !!v.reasonCode, { message: 'reason is required' });

export const messageSchema = z
  .object({
    body: z.string().trim().max(4000).optional(),
    message: z.string().trim().max(4000).optional(),
    evidenceFileIds: z.array(z.string().min(1).max(500)).max(10).optional(),
  })
  .refine((v) => !!(v.body || v.message) || !!v.evidenceFileIds?.length, { message: 'body or evidenceFileIds is required' });

export const uploadSchema = z.object({
  contentType: z.string().min(3),
  sizeBytes: z.coerce.number().int().positive(),
});

export const assignSchema = z.object({
  adminId: z.string().uuid().optional(),
  reason: z.string().trim().max(500).optional(),
});

export const resolveSchema = z.object({
  decision: z.enum(['REFUND_CUSTOMER', 'PAY_DRIVER', 'PARTIAL', 'CLOSE']),
  refundSantim: z.number().int().nonnegative().optional().nullable(),
  driverAdjustmentSantim: z.number().int().optional().nullable(),
  notes: z.string().trim().max(4000).optional(),
});

export const escalateSchema = z.object({ reason: z.string().trim().min(1).max(1000) });

/** Old admin-web: PATCH /admin/disputes/:id {status, resolutionNotes}. */
export const legacyUpdateSchema = z.object({
  status: z.string().min(1),
  resolutionNotes: z.string().max(4000).optional(),
});
