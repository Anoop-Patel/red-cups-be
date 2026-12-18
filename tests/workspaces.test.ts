import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { Guest } from '../src/models/Guest.js';
import { authService } from '../src/services/authService.js';
import { runInWorkspace } from '../src/utils/workspace.js';
import { addDays, app, today } from './helpers.js';

const TEST_ADMIN = { email: 'tester@example.com', mobile: '9000012345', name: 'Test Admin', password: 'tester-pass-1', workspace: 'test' };

let mainToken = '';
let testToken = '';
const as = (token: string) => ({
  get: (p: string) => request(app).get(`/api${p}`).set('Authorization', `Bearer ${token}`),
  post: (p: string, b?: object) => request(app).post(`/api${p}`).set('Authorization', `Bearer ${token}`).send(b),
  put: (p: string, b?: object) => request(app).put(`/api${p}`).set('Authorization', `Bearer ${token}`).send(b),
  patch: (p: string, b?: object) => request(app).patch(`/api${p}`).set('Authorization', `Bearer ${token}`).send(b),
  delete: (p: string) => request(app).delete(`/api${p}`).set('Authorization', `Bearer ${token}`),
});
const event = (name: string) => ({ name, date: addDays(today, 7), venue: 'Hall', fee: 1000 });
const guest = (eventId: string, mobile: string) => ({
  fullName: 'Same Person',
  countryCode: '+91',
  mobile,
  gender: 'Male',
  eventId,
  registrationDate: today,
  totalFee: 1000,
  initialPayment: 200,
  initialPaymentMethod: 'UPI',
});

beforeAll(async () => {
  await authService.upsertAdmin(TEST_ADMIN);
  mainToken = (await request(app).post('/api/auth/login').send({ identifier: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD })).body.token;
  const res = await request(app).post('/api/auth/login').send({ identifier: TEST_ADMIN.mobile, password: TEST_ADMIN.password });
  expect(res.body.admin).toMatchObject({ workspace: 'test', mobile: TEST_ADMIN.mobile });
  testToken = res.body.token;
});

describe('workspace isolation', () => {
  it('keeps events, guests, payments, receipts and settings completely separate', async () => {
    const main = as(mainToken);
    const test = as(testToken);

    const mainEvent = (await main.post('/events', event('Real Event'))).body;
    const testEvent = (await test.post('/events', event('Test Event'))).body;

    // the same mobile can exist in both workspaces
    const mainGuest = (await main.post('/guests', guest(mainEvent.id, '9811100000'))).body.guest;
    const testGuest = (await test.post('/guests', guest(testEvent.id, '9811100000'))).body.guest;
    expect(mainGuest.id).not.toBe(testGuest.id);

    // lists only show your own workspace
    const [mEvents, tEvents, mGuests, tGuests] = await Promise.all([main.get('/events'), test.get('/events'), main.get('/guests'), test.get('/guests')]);
    expect(mEvents.body.map((e: { name: string }) => e.name)).toContain('Real Event');
    expect(mEvents.body.map((e: { name: string }) => e.name)).not.toContain('Test Event');
    expect(tEvents.body.map((e: { name: string }) => e.name)).toEqual(['Test Event']);
    expect(tGuests.body.map((g: { id: string }) => g.id)).toEqual([testGuest.id]);
    expect(mGuests.body.some((g: { id: string }) => g.id === testGuest.id)).toBe(false);
    for (const list of [(await test.get('/payments')).body, (await test.get('/receipts')).body]) {
      expect(list.every((x: { guestId: string }) => x.guestId === testGuest.id)).toBe(true);
    }
    expect(JSON.stringify(tGuests.body)).not.toContain('workspace');

    // numbering is per workspace: the test workspace starts at 001
    expect(testGuest.guestCode).toMatch(/-001$/);

    // settings are per workspace
    await test.patch('/settings', { organizationName: 'Sandbox Org' });
    expect((await test.get('/settings')).body.organizationName).toBe('Sandbox Org');
    expect((await main.get('/settings')).body.organizationName).not.toBe('Sandbox Org');
  });

  it("cannot read or change another workspace's records by id", async () => {
    const main = as(mainToken);
    const test = as(testToken);
    const mainEvent = (await main.post('/events', event('Private Real Event'))).body;
    const { guest: mainGuest, receipt } = (await main.post('/guests', guest(mainEvent.id, '9822200000'))).body;
    const payment = (await main.get(`/guests/${mainGuest.id}/payments`)).body[0];

    expect((await test.get(`/events/${mainEvent.id}`)).status).toBe(404);
    expect((await test.put(`/events/${mainEvent.id}`, event('Hijacked'))).status).toBe(404);
    expect((await test.delete(`/events/${mainEvent.id}`)).status).toBe(404);
    expect((await test.get(`/guests/${mainGuest.id}`)).status).toBe(404);
    expect((await test.delete(`/guests/${mainGuest.id}`)).status).toBe(404);
    expect((await test.post(`/guests/${mainGuest.id}/check-in`)).status).toBe(404);
    expect((await test.get(`/guests/${mainGuest.id}/payments`)).status).toBe(404);
    expect((await test.post(`/guests/${mainGuest.id}/receipts/current`)).status).toBe(404);
    expect((await test.post('/payments', { guestId: mainGuest.id, amount: 10, method: 'UPI', paymentDate: today })).status).toBe(404);
    expect((await test.put(`/payments/${payment.id}`, { amount: 10, method: 'UPI', paymentDate: today })).status).toBe(404);
    expect((await test.delete(`/payments/${payment.id}`)).status).toBe(404);
    expect((await test.get(`/receipts/${receipt.id}`)).status).toBe(404);
    // registering a test guest into a real event is refused
    expect((await test.post('/guests', guest(mainEvent.id, '9833300000'))).status).toBe(400);

    // and the real record is untouched
    const after = (await main.get(`/guests/${mainGuest.id}`)).body;
    expect(after).toMatchObject({ amountPaid: 200, checkedInAt: null });
  });

  it('public QR verification works for both workspaces', async () => {
    const test = as(testToken);
    const ev = (await test.post('/events', event('QR Test'))).body;
    const g = (await test.post('/guests', guest(ev.id, '9844400000'))).body.guest;
    const res = await request(app).get(`/api/verify/${g.verificationToken}`);
    expect(res.status).toBe(200);
    expect(res.body.event.name).toBe('QR Test');
  });

  it('refuses database access with no workspace in context (fail closed)', async () => {
    await expect(Guest.find()).rejects.toThrow(/No workspace in context/);
    await expect(Guest.create({})).rejects.toThrow();
    // explicitly scoped access works
    const rows = await runInWorkspace('test', () => Guest.find());
    expect(rows.length).toBeGreaterThan(0);
  });
});
