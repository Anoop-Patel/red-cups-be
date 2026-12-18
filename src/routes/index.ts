import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { requireAdmin } from '../middleware/auth.js';
import { validateBody, validateIdParam } from '../middleware/validate.js';
import { authService } from '../services/authService.js';
import { eventService } from '../services/eventService.js';
import { guestService } from '../services/guestService.js';
import { paymentService } from '../services/paymentService.js';
import { receiptService } from '../services/receiptService.js';
import { settingsService } from '../services/settingsService.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';
import {
  eventSchema,
  guestCreateSchema,
  guestUpdateSchema,
  changePasswordSchema,
  loginSchema,
  paymentCreateSchema,
  paymentUpdateSchema,
  settingsSchema,
} from '../validation/schemas.js';

export const router = Router();
const id = validateIdParam();

/* ---------- public ---------- */
router.get('/health', (_req, res) => {
  res.json({ status: 'ok', db: mongoose.connection.readyState === 1 ? 'up' : 'down', time: new Date().toISOString() });
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: env.NODE_ENV === 'test' ? 1000 : 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({ error: { code: 'TOO_MANY_REQUESTS', message: 'Too many sign-in attempts. Try again in a few minutes.' } }),
});

router.post(
  '/auth/login',
  loginLimiter,
  validateBody(loginSchema),
  h(async (req, res) => {
    const { token, admin } = await authService.login(req.body.identifier, req.body.password);
    res.json({ token, admin });
  }),
);

router.get('/verify/:token', h(async (req, res) => res.json(await receiptService.verify(String(req.params.token)))));

/* ---------- admin ---------- */
const admin = Router();
admin.use(requireAdmin);

admin.get('/auth/me', h(async (req, res) => res.json(await authService.me(req.admin!.sub))));
admin.post(
  '/auth/change-password',
  loginLimiter,
  validateBody(changePasswordSchema),
  h(async (req, res) => {
    const { token, admin: account } = await authService.changePassword(req.admin!.sub, req.body.currentPassword, req.body.newPassword);
    res.json({ token, admin: account });
  }),
);

// Events
admin.get('/events', h(async (_req, res) => res.json(await eventService.list())));
admin.get('/events/:id', id, h(async (req, res) => res.json(await eventService.getById(req.params.id))));
admin.post('/events', validateBody(eventSchema), h(async (req, res) => res.status(201).json(await eventService.create(req.body))));
admin.put('/events/:id', id, validateBody(eventSchema), h(async (req, res) => res.json(await eventService.update(req.params.id, req.body))));
admin.delete('/events/:id', id, h(async (req, res) => {
  await eventService.remove(req.params.id);
  res.status(204).end();
}));

// Guests
admin.get('/guests', h(async (_req, res) => res.json(await guestService.list())));
admin.get('/guests/:id', id, h(async (req, res) => res.json(await guestService.getById(req.params.id))));
admin.post('/guests', validateBody(guestCreateSchema), h(async (req, res) => res.status(201).json(await guestService.create(req.body))));
admin.put('/guests/:id', id, validateBody(guestUpdateSchema), h(async (req, res) => res.json(await guestService.update(req.params.id, req.body))));
admin.delete('/guests/:id', id, h(async (req, res) => {
  await guestService.remove(req.params.id);
  res.status(204).end();
}));
admin.post('/guests/:id/check-in', id, h(async (req, res) => res.json(await guestService.checkIn(req.params.id))));
admin.delete('/guests/:id/check-in', id, h(async (req, res) => res.json(await guestService.undoCheckIn(req.params.id))));
admin.get('/guests/:id/payments', id, h(async (req, res) => {
  await guestService.getById(req.params.id);
  res.json(await paymentService.list({ guestId: req.params.id }));
}));
admin.get('/guests/:id/receipts', id, h(async (req, res) => {
  await guestService.getById(req.params.id);
  res.json(await receiptService.list(req.params.id));
}));
admin.post('/guests/:id/receipts', id, h(async (req, res) => res.status(201).json(await receiptService.generate(req.params.id))));
admin.post('/guests/:id/receipts/current', id, h(async (req, res) => {
  const { receipt, created } = await receiptService.ensureCurrent(req.params.id);
  res.status(created ? 201 : 200).json(receipt);
}));

// Payments
admin.get('/payments', h(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 0, 0), 500) || undefined;
  const offset = Math.max(Number(req.query.offset) || 0, 0) || undefined;
  res.json(await paymentService.list({ limit, offset }));
}));
admin.post('/payments', validateBody(paymentCreateSchema), h(async (req, res) => res.status(201).json(await paymentService.create(req.body))));
admin.put('/payments/:id', id, validateBody(paymentUpdateSchema), h(async (req, res) => res.json(await paymentService.update(req.params.id, req.body))));
admin.delete('/payments/:id', id, h(async (req, res) => res.json({ guest: await paymentService.remove(req.params.id) })));

// Receipts
admin.get('/receipts', h(async (_req, res) => res.json(await receiptService.list())));
admin.get('/receipts/:id', id, h(async (req, res) => res.json(await receiptService.getById(req.params.id))));

// Settings
admin.get('/settings', h(async (_req, res) => res.json(await settingsService.get())));
admin.patch('/settings', validateBody(settingsSchema), h(async (req, res) => res.json(await settingsService.update(req.body))));

router.use(admin);
