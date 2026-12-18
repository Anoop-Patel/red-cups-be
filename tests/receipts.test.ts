import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { api, app, createEvent, createGuest, pay, today } from './helpers.js';

describe('receipts', () => {
  it('ensureCurrent reuses the latest receipt when nothing changed', async () => {
    const e = await createEvent();
    const { guest, receipt } = await createGuest(e.id, { initialPayment: 100 });
    const res = await api('post', `/guests/${guest.id}/receipts/current`);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(receipt.id);
  });

  it('ensureCurrent issues a new receipt after the account changes', async () => {
    const e = await createEvent();
    const { guest } = await createGuest(e.id, { initialPayment: 100 });
    const { payment, receipt } = (await pay(guest.id, 100)).body;
    // editing a payment doesn't issue a receipt, so the latest one is now stale
    await api('put', `/payments/${payment.id}`, { amount: 150, method: 'UPI', paymentDate: today });
    const res = await api('post', `/guests/${guest.id}/receipts/current`);
    expect(res.status).toBe(201);
    expect(res.body.id).not.toBe(receipt.id);
    expect(res.body.amountPaid).toBe(250);
  });

  it('old receipts are immutable snapshots', async () => {
    const e = await createEvent();
    const { guest, receipt } = await createGuest(e.id, { initialPayment: 100, fullName: 'Old Name' });
    await pay(guest.id, 200);
    await api('put', `/guests/${guest.id}`, {
      fullName: 'New Name',
      countryCode: '+91',
      mobile: guest.mobile,
      gender: 'Male',
      eventId: e.id,
      registrationDate: today,
      totalFee: 1500,
    });
    const old = await api('get', `/receipts/${receipt.id}`);
    expect(old.body).toMatchObject({ guestName: 'Old Name', amountPaid: 100 });
  });

  it('receipt numbers stay unique under concurrency; 404s for unknown ids', async () => {
    const e = await createEvent();
    const { guest } = await createGuest(e.id);
    await Promise.all([api('post', `/guests/${guest.id}/receipts`), api('post', `/guests/${guest.id}/receipts`)]);
    const list = await api('get', `/guests/${guest.id}/receipts`);
    expect(list.body).toHaveLength(3);
    const nos = list.body.map((r: { receiptNo: string }) => r.receiptNo);
    expect(new Set(nos).size).toBe(3);
    expect((await api('get', '/guests/64b7f0f0f0f0f0f0f0f0f0f0/receipts')).status).toBe(404);
    expect((await api('get', '/receipts/64b7f0f0f0f0f0f0f0f0f0f0')).status).toBe(404);
  });
});

describe('public verification', () => {
  it('works without auth and exposes only the safe fields', async () => {
    const e = await createEvent({ name: 'Verify Party' });
    const { guest } = await createGuest(e.id, { mobile: '9876500001', fullName: 'Verify Me', initialPayment: 500 });
    const res = await request(app).get(`/api/verify/${guest.verificationToken}`);
    expect(res.status).toBe(200);
    expect(res.body.guest).toMatchObject({
      fullName: 'Verify Me',
      maskedMobile: '+91 98XXXXX001',
      paymentStatus: 'Partially Paid',
      pendingAmount: 1000,
    });
    expect(res.body.event).toMatchObject({ name: 'Verify Party' });
    expect(res.body.receipt.receiptNo).toMatch(/^RC-/);
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain('9876500001');
    expect(raw).not.toMatch(/"id"|eventId|verificationToken|totalFee/);
  });

  it('token lookup is case-insensitive', async () => {
    const e = await createEvent();
    const { guest } = await createGuest(e.id);
    expect((await request(app).get(`/api/verify/${guest.verificationToken.toLowerCase()}`)).status).toBe(200);
  });

  it.each(['DEADBEEFDEADBEEFDEADBEEF', 'not-a-token', '%7B%22%24ne%22%3A1%7D', 'A'.repeat(200)])('404s for %s', async (t) => {
    const res = await request(app).get(`/api/verify/${t}`);
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe('Registration not found');
  });

  it('reflects deletion immediately', async () => {
    const e = await createEvent();
    const { guest } = await createGuest(e.id);
    await api('delete', `/guests/${guest.id}`);
    expect((await request(app).get(`/api/verify/${guest.verificationToken}`)).status).toBe(404);
  });
});

describe('settings', () => {
  it('returns defaults and applies a partial update', async () => {
    const get = await api('get', '/settings');
    expect(get.body).toMatchObject({ organizationName: expect.any(String), defaultCountryCode: '+91' });
    expect(get.body).not.toHaveProperty('_id');
    const up = await api('patch', '/settings', { organizationName: 'Red Cups Pune' });
    expect(up.body.organizationName).toBe('Red Cups Pune');
    expect(up.body.defaultCountryCode).toBe('+91');
  });

  it.each([
    [{ organizationName: '' }, 'organizationName'],
    [{ contactEmail: 'nope' }, 'contactEmail'],
    [{ defaultCountryCode: '+0' }, 'defaultCountryCode'],
    [{ receiptFooterNote: 'x'.repeat(301) }, 'receiptFooterNote'],
  ])('rejects %j', async (patch, field) => {
    const res = await api('patch', '/settings', patch);
    expect(res.status).toBe(400);
    expect(res.body.error.fields[field]).toBeTruthy();
  });

  it('rejects unknown keys (no mass assignment)', async () => {
    const res = await api('patch', '/settings', { _id: 'other', isAdmin: true });
    expect(res.status).toBe(400);
  });
});
