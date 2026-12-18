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

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
export const corsOrigins = env.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean);
