import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { api, app, createEvent, createGuest, pay } from './helpers.js';

describe('per-guest price within one event', () => {
  it('each guest keeps their own price, received and pending', async () => {
    const e = await createEvent({ fee: 1500 });
    const a = (await createGuest(e.id, { totalFee: 1200, initialPayment: 400 })).guest;
    const b = (await createGuest(e.id, { totalFee: 2000, initialPayment: 500 })).guest;
    const c = (await createGuest(e.id, { totalFee: 1500 })).guest;

    expect(a).toMatchObject({ totalFee: 1200, amountPaid: 400, pendingAmount: 800, paymentStatus: 'Partially Paid' });
    expect(b).toMatchObject({ totalFee: 2000, amountPaid: 500, pendingAmount: 1500, paymentStatus: 'Partially Paid' });
    expect(c).toMatchObject({ totalFee: 1500, amountPaid: 0, pendingAmount: 1500, paymentStatus: 'Pending' });

    // a payment is limited by THAT guest's pending amount, not the event price
    const over = await pay(a.id, 800.01);
    expect(over.body.error.fields.amount).toBe('Cannot exceed the pending amount of ₹800');
    expect((await pay(a.id, 800)).body.guest).toMatchObject({ pendingAmount: 0, paymentStatus: 'Paid' });
    expect((await pay(b.id, 1500)).body.guest).toMatchObject({ pendingAmount: 0, paymentStatus: 'Paid' });
  });

  it("changing the event's default price doesn't touch existing guests", async () => {
    const e = await createEvent({ fee: 1000 });
    const g = (await createGuest(e.id, { totalFee: 1200, initialPayment: 400 })).guest;
    await api('put', `/events/${e.id}`, { name: 'Renamed', date: e.date, venue: 'Hall', fee: 5000 });
    expect((await api('get', `/guests/${g.id}`)).body).toMatchObject({ totalFee: 1200, pendingAmount: 800 });
  });

  it("a guest's price can be raised or lowered later (not below what they paid)", async () => {
    const e = await createEvent({ fee: 1000 });
    const { guest } = await createGuest(e.id, { totalFee: 1200, initialPayment: 400 });
    const body = { fullName: guest.fullName, countryCode: '+91', mobile: guest.mobile, gender: guest.gender, eventId: e.id, registrationDate: guest.registrationDate };
    expect((await api('put', `/guests/${guest.id}`, { ...body, totalFee: 900 })).body).toMatchObject({ totalFee: 900, pendingAmount: 500 });
    expect((await api('put', `/guests/${guest.id}`, { ...body, totalFee: 399 })).status).toBe(400);
  });
});

describe('chief guest (optional)', () => {
  it('is optional, saved trimmed, editable, clearable, and shown on QR verification', async () => {
    const plain = await createEvent();
    expect((await api('get', `/events/${plain.id}`)).body.chiefGuest).toBe('');

    const e = await createEvent({ chiefGuest: '  Dr.  A. Sharma,  District Collector ' });
    expect((await api('get', `/events/${e.id}`)).body.chiefGuest).toBe('Dr. A. Sharma, District Collector');

    const { guest } = await createGuest(e.id);
    const v = await request(app).get(`/api/verify/${guest.verificationToken}`);
    expect(v.body.event.chiefGuest).toBe('Dr. A. Sharma, District Collector');

    const up = await api('put', `/events/${e.id}`, { name: 'X', date: e.date, venue: 'Hall', fee: 100, chiefGuest: '' });
    expect(up.body.chiefGuest).toBe('');
    const v2 = await request(app).get(`/api/verify/${guest.verificationToken}`);
    expect(v2.body.event).not.toHaveProperty('chiefGuest');
  });

  it('rejects names over 100 characters', async () => {
    const res = await api('post', '/events', { name: 'X', date: '2030-01-01', venue: 'V', fee: 100, chiefGuest: 'x'.repeat(101) });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.chiefGuest).toBe('Keep it under 100 characters');
  });
});

describe('mobile number is optional', () => {
  it('registers several guests without a number in the same event; numbers still unique', async () => {
    const e = await createEvent();
    const a = (await createGuest(e.id, { mobile: '' })).guest;
    const b = (await createGuest(e.id, { mobile: undefined })).guest;
    expect(a.mobile).toBe('');
    expect(b.mobile).toBe('');

    const v = await request(app).get(`/api/verify/${a.verificationToken}`);
    expect(v.status).toBe(200);
    expect(v.body.guest.maskedMobile).toBe('');

    // a number, when given, is still validated and still unique per event
    expect((await api('post', '/guests', { fullName: 'Bad Num', countryCode: '+91', mobile: '123', gender: 'Male', eventId: e.id, registrationDate: a.registrationDate, totalFee: 100 })).status).toBe(400);
    await createGuest(e.id, { mobile: '9876500001' });
    const dup = await api('post', '/guests', { fullName: 'Dup Num', countryCode: '+91', mobile: '9876500001', gender: 'Male', eventId: e.id, registrationDate: a.registrationDate, totalFee: 100 });
    expect(dup.status).toBe(409);
  });

  it('a number can be added later and removed again', async () => {
    const e = await createEvent();
    const { guest } = await createGuest(e.id, { mobile: '' });
    const body = { fullName: guest.fullName, countryCode: '+91', gender: guest.gender, eventId: e.id, registrationDate: guest.registrationDate, totalFee: guest.totalFee };
    expect((await api('put', `/guests/${guest.id}`, { ...body, mobile: '9876500002' })).body.mobile).toBe('9876500002');
    expect((await api('put', `/guests/${guest.id}`, { ...body, mobile: '' })).body.mobile).toBe('');
  });
});
