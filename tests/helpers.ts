import request from 'supertest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { addDays, todayIST } from '../src/utils/dates.js';

export const app = createApp();
export const today = todayIST();
export { addDays };

let token = '';
export const login = async () => {
  if (token) return token;
  const res = await request(app).post('/api/auth/login').send({ email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  token = res.body.token;
  return token;
};

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
export const api = async (method: Method, path: string, body?: unknown) => {
  const t = await login();
  const req = request(app)[method](`/api${path}`).set('Authorization', `Bearer ${t}`);
  return body === undefined ? req : req.send(body as object);
};

let mobileSeq = 0;
/** Unique valid Indian mobile per call. */
export const mobile = () => `9${String(100000000 + (Date.now() % 1000) * 1000 + ++mobileSeq).slice(-9)}`;

export const createEvent = async (over: Record<string, unknown> = {}) => {
  const res = await api('post', '/events', {
    name: `Test Event ${Math.random().toString(36).slice(2, 7)}`,
    date: addDays(today, 10),
    venue: 'Test Venue, Mumbai',
    fee: 1500,
    ...over,
  });
  if (res.status !== 201) throw new Error(`createEvent: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { id: string; fee: number; date: string };
};

export const guestBody = (eventId: string, over: Record<string, unknown> = {}) => ({
  fullName: 'Test Guest',
  countryCode: '+91',
  mobile: mobile(),
  gender: 'Female',
  eventId,
  registrationDate: today,
  totalFee: 1500,
  initialPayment: 0,
  initialPaymentMethod: 'UPI',
  ...over,
});

export const createGuest = async (eventId: string, over: Record<string, unknown> = {}) => {
  const res = await api('post', '/guests', guestBody(eventId, over));
  if (res.status !== 201) throw new Error(`createGuest: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { guest: Record<string, any>; receipt: Record<string, any> };
};

export const pay = (guestId: string, amount: unknown, over: Record<string, unknown> = {}) =>
  api('post', '/payments', { guestId, amount, method: 'UPI', paymentDate: today, ...over });
