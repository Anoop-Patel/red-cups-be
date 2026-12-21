import { Types } from 'mongoose';
import { z } from 'zod';
import { addDays, isValidISODate, todayIST } from '../utils/dates.js';

export const COUNTRY_RULES: Record<string, { min: number; max: number; pattern?: RegExp }> = {
  '+91': { min: 10, max: 10, pattern: /^[6-9]\d{9}$/ },
  '+971': { min: 8, max: 9 },
  '+1': { min: 10, max: 10 },
  '+44': { min: 10, max: 10 },
  '+61': { min: 9, max: 9 },
  '+65': { min: 8, max: 8 },
  '+977': { min: 10, max: 10 },
};

const MAX_AMOUNT = 10_000_000; // ₹1 crore sanity cap

const twoDecimals = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

const amount = (label: string) =>
  z
    .number({ invalid_type_error: `${label} must be a number`, required_error: `${label} is required` })
    .finite(`${label} must be a valid amount`)
    .positive(`${label} must be greater than 0`)
    .max(MAX_AMOUNT, `${label} is too large`)
    .refine(twoDecimals, 'Use at most 2 decimal places');

const isoDate = (label: string, opts: { notFuture?: boolean } = {}) =>
  z
    .string({ required_error: `${label} is required` })
    .refine(isValidISODate, `${label} must be a valid date (yyyy-mm-dd)`)
    // +1 day tolerance for clients in other time zones
    .refine((d) => !opts.notFuture || d <= addDays(todayIST(), 1), `${label} cannot be in the future`);

export const objectId = (label: string) =>
  z.string({ required_error: `${label} is required` }).refine((v) => Types.ObjectId.isValid(v), `Invalid ${label}`);

/* ---------------- Events ---------------- */
export const eventSchema = z.object({
  name: z.string({ required_error: 'Event name is required' }).trim().min(1, 'Event name is required').max(80, 'Keep the name under 80 characters'),
  date: isoDate('Event date'),
  venue: z.string({ required_error: 'Venue is required' }).trim().min(1, 'Venue is required').max(160),
  fee: amount('Event fee'),
  description: z.string().trim().max(1000).optional().default(''),
  chiefGuest: z
    .string()
    .trim()
    .transform((s) => s.replace(/\s+/g, ' '))
    .pipe(z.string().max(100, 'Keep it under 100 characters'))
    .optional()
    .default(''),
  registrationStatus: z.enum(['Open', 'Closed']).optional().default('Open'),
});
export type EventInput = z.infer<typeof eventSchema>;

/* ---------------- Guests ---------------- */
const guestBase = z.object({
  fullName: z
    .string({ required_error: 'Full name is required' })
    .trim()
    .transform((s) => s.replace(/\s+/g, ' '))
    .pipe(
      z
        .string()
        .min(1, 'Full name is required')
        .min(2, 'Name is too short')
        .max(60, 'Keep the name under 60 characters')
        .regex(/^[\p{L}\s.'-]+$/u, 'Use letters, spaces, dots and hyphens only'),
    ),
  countryCode: z.string({ required_error: 'Country code is required' }).refine((c) => c in COUNTRY_RULES, 'Unsupported country code'),
  mobile: z.string({ invalid_type_error: 'Enter a valid mobile number' }).optional().default('').transform((s) => s.replace(/\D/g, '')),
  gender: z.enum(['Male', 'Female', 'Other'], { errorMap: () => ({ message: 'Select a gender' }) }),
  eventId: objectId('event'),
  registrationDate: isoDate('Registration date', { notFuture: true }),
  totalFee: amount('Event fee'),
});

const checkMobile = (v: { countryCode: string; mobile: string }, ctx: z.RefinementCtx) => {
  const rule = COUNTRY_RULES[v.countryCode];
  if (!v.mobile) return; // optional
  if (!rule) return;
  if (v.mobile.length < rule.min || v.mobile.length > rule.max) {
    ctx.addIssue({
      code: 'custom',
      path: ['mobile'],
      message: rule.min === rule.max ? `Mobile number must be ${rule.min} digits` : `Mobile number must be ${rule.min}–${rule.max} digits`,
    });
  } else if (rule.pattern && !rule.pattern.test(v.mobile)) {
    ctx.addIssue({ code: 'custom', path: ['mobile'], message: 'Enter a valid mobile number' });
  }
};

export const guestCreateSchema = guestBase
  .extend({
    initialPayment: z
      .number({ invalid_type_error: 'Enter a valid amount' })
      .finite()
      .min(0, 'Enter a valid amount')
      .refine(twoDecimals, 'Use at most 2 decimal places')
      .optional()
      .default(0),
    initialPaymentMethod: z.enum(['Cash', 'UPI', 'Bank Transfer', 'Other']).optional().default('Cash'),
  })
  .superRefine((v, ctx) => {
    checkMobile(v, ctx);
    if (v.initialPayment > v.totalFee) {
      ctx.addIssue({ code: 'custom', path: ['initialPayment'], message: 'Payment cannot exceed the total event fee' });
    }
  });
export type GuestCreateInput = z.infer<typeof guestCreateSchema>;

export const guestUpdateSchema = guestBase.superRefine(checkMobile);
export type GuestUpdateInput = z.infer<typeof guestUpdateSchema>;

/* ---------------- Payments ---------------- */
const paymentFields = {
  amount: amount('Amount'),
  method: z.enum(['Cash', 'UPI', 'Bank Transfer', 'Other'], { errorMap: () => ({ message: 'Select a payment method' }) }),
  paymentDate: isoDate('Payment date', { notFuture: true }),
  notes: z.string().trim().max(200, 'Keep notes under 200 characters').optional().default(''),
};
export const paymentCreateSchema = z.object({ guestId: objectId('guest'), ...paymentFields });
export const paymentUpdateSchema = z.object(paymentFields);
export type PaymentCreateInput = z.infer<typeof paymentCreateSchema>;
export type PaymentUpdateInput = z.infer<typeof paymentUpdateSchema>;

/* ---------------- Auth & settings ---------------- */
/** Login with email OR mobile. `email` is accepted as an alias for older clients. */
export const loginSchema = z.preprocess(
  (v) => (v && typeof v === 'object' ? { ...(v as object), identifier: (v as Record<string, unknown>).identifier ?? (v as Record<string, unknown>).email } : v),
  z.object({
    identifier: z
      .string({ required_error: 'Enter your email or mobile number', invalid_type_error: 'Enter your email or mobile number' })
      .trim()
      .min(1, 'Enter your email or mobile number')
      .superRefine((id, ctx) => {
        if (id.includes('@')) {
          if (!z.string().email().safeParse(id).success) ctx.addIssue({ code: 'custom', message: 'Enter a valid email' });
        } else if (!/^\d{10}$/.test(normaliseLoginMobile(id))) {
          ctx.addIssue({ code: 'custom', message: 'Enter a valid email or 10-digit mobile number' });
        }
      }),
    password: z.string({ required_error: 'Password is required' }).min(1, 'Password is required'),
  }),
);

/** "+91 95496 93417", "09549693417", "919549693417" → "9549693417" */
export const normaliseLoginMobile = (raw: string) => {
  const d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return d.slice(2);
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  return d;
};

export const changePasswordSchema = z
  .object({
    currentPassword: z.string({ required_error: 'Enter your current password' }).min(1, 'Enter your current password'),
    newPassword: z
      .string({ required_error: 'Enter a new password' })
      .min(8, 'Use at least 8 characters')
      .max(128, 'Use at most 128 characters')
      .refine((p) => p.trim() === p, 'Password cannot start or end with a space'),
    confirmPassword: z.string({ required_error: 'Confirm the new password' }),
  })
  .superRefine((v, ctx) => {
    if (v.confirmPassword !== v.newPassword) ctx.addIssue({ code: 'custom', path: ['confirmPassword'], message: 'Passwords do not match' });
    if (v.newPassword === v.currentPassword) ctx.addIssue({ code: 'custom', path: ['newPassword'], message: 'Choose a password different from the current one' });
  });

export const settingsSchema = z
  .object({
    organizationName: z.string().trim().min(1, 'Organisation name is required').max(60),
    contactPhone: z.string().trim().max(30),
    contactEmail: z.union([z.literal(''), z.string().trim().email('Enter a valid email')]),
    defaultCountryCode: z.string().refine((c) => c in COUNTRY_RULES, 'Unsupported country code'),
    receiptFooterNote: z.string().trim().max(300),
  })
  .partial()
  .strict();
