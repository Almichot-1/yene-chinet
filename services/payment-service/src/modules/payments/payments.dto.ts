import { z } from 'zod';

const santim = z.number().int().nonnegative();

export const checkoutSchema = z.object({ orderId: z.string().uuid() });

export const internalCheckoutSchema = z.object({
  orderId: z.string().uuid(),
  customerId: z.string().uuid(),
  amountSantim: z.number().int().positive(),
  subtotalSantim: santim,
  vatSantim: santim,
  platformFeeSantim: santim,
  currency: z.literal('ETB').default('ETB'),
  customer: z
    .object({ fullName: z.string().nullable().optional(), email: z.string().nullable().optional(), phone: z.string().nullable().optional() })
    .nullable()
    .optional(),
});

export const refundSchema = z.object({
  amountSantim: z.number().int().positive().optional(),
  reason: z.string().trim().min(1).max(500),
  driverAdjustmentSantim: santim.optional(),
});
