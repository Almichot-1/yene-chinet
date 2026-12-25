import { z } from 'zod';

/** Old signup roles are accepted and mapped (company -> CUSTOMER with company profile). */
export const SELF_SIGNUP_ROLES = ['CUSTOMER', 'DRIVER', 'FLEET_OWNER', 'customer', 'company', 'driver', 'fleet_owner'] as const;

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'fullName is required').max(120),
  phone: z.string().min(9),
  password: z.string().min(1),
  email: z.string().email().optional().nullable(),
  role: z.enum(SELF_SIGNUP_ROLES).optional(),
  companyName: z.string().trim().max(200).optional().nullable(),
  tinNumber: z.string().trim().max(50).optional().nullable(),
  locale: z.enum(['en', 'am', 'om', 'ti']).optional(),
});

export const otpSendSchema = z.object({
  phone: z.string().min(9),
  purpose: z.enum(['REGISTER', 'LOGIN', 'PASSWORD_RESET']).default('REGISTER'),
});

export const otpVerifySchema = z.object({
  phone: z.string().min(9),
  code: z.string().regex(/^\d{4,8}$/, 'code must be digits'),
});

export const loginSchema = z
  .object({
    phone: z.string().optional(),
    email: z.string().email().optional(),
    password: z.string().min(1, 'Password is required'),
  })
  .refine((v) => !!v.phone || !!v.email, { message: 'Provide phone or email to login' });

export const otpLoginSchema = z.object({
  phone: z.string().min(9),
  code: z.string().regex(/^\d{4,8}$/),
});

export const refreshSchema = z.object({ refreshToken: z.string().min(10) });

export const logoutSchema = z.object({ refreshToken: z.string().optional() }).optional().default({});

export const forgotPasswordSchema = z
  .object({ phone: z.string().optional(), email: z.string().email().optional() })
  .refine((v) => !!v.phone || !!v.email, { message: 'Provide phone or email' });

export const resetPasswordSchema = z.object({
  phone: z.string().min(9),
  /** The OTP code sent by /auth/forgot-password (old field name kept). */
  token: z.string().min(4),
  newPassword: z.string().min(1),
});

export const googleIdTokenSchema = z.object({
  idToken: z.string().min(10),
  role: z.enum(SELF_SIGNUP_ROLES).optional(),
});

export const googleCodeSchema = z.object({ code: z.string().min(4), role: z.enum(SELF_SIGNUP_ROLES).optional() });

export const googleVerifyPhoneSchema = z.object({
  pendingToken: z.string().min(10),
  phone: z.string().min(9),
  code: z.string().regex(/^\d{4,8}$/).optional(),
  password: z.string().optional(),
});
