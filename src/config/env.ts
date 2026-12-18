import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  MONGODB_DB_NAME: z.string().min(1).default('redcups'),
  MONGODB_TEST_DB_NAME: z.string().min(1).default('redcups_test'),
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  PUBLIC_APP_URL: z.string().url().default('http://localhost:5173'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('12h'),
  ADMIN_EMAIL: z.string().email().default('admin@redcups.in'),
  ADMIN_PASSWORD: z.string().min(6).default('admin123'),
  ADMIN_MOBILE: z
    .string()
    .regex(/^[6-9]\d{9}$/, 'ADMIN_MOBILE must be a 10-digit Indian mobile number')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  ADMIN_NAME: z.string().default('Event Admin'),
});

/** True on Vercel (serverless): never exit the process there, report the problem instead. */
export const isServerless = !!process.env.VERCEL;

const parsed = schema.safeParse(process.env);

/**
 * Names (never values) of missing/invalid variables. On Vercel the API stays up and
 * answers every request with a 503 listing them, instead of crashing the function.
 */
export const envProblems: string[] = parsed.success
  ? []
  : Object.entries(parsed.error.flatten().fieldErrors).map(([k, v]) => `${k}: ${(v ?? []).join(', ')}`);

if (!parsed.success) {
  console.error('Invalid environment configuration →', envProblems.join(' | '));
  if (!isServerless) process.exit(1);
}

// With invalid config on Vercel, fall back to inert placeholders; the config guard blocks every route.
export const env = parsed.success
  ? parsed.data
  : schema.parse({ MONGODB_URI: 'mongodb://invalid', JWT_SECRET: 'x'.repeat(32) });
/** The app's own frontends are always allowed, so a mistyped CORS_ORIGIN can't lock admins out. */
const BUILT_IN_ORIGINS = ['https://red-cups.vercel.app', 'http://localhost:5173', 'http://localhost:5180'];

// Tolerate quotes, spaces and trailing slashes ("https://app.vercel.app/" is the same origin as "https://app.vercel.app")
export const corsOrigins = [
  ...new Set([
    ...BUILT_IN_ORIGINS,
    ...env.CORS_ORIGIN.split(/[,\s]+/)
      .map((s) => s.trim().replace(/^["']|["']$/g, '').replace(/\/+$/, ''))
      .filter(Boolean),
  ]),
];
