import { describe, expect, it } from 'vitest';
import { addDays, api, createEvent, createGuest, guestBody, mobile, pay, today } from './helpers.js';

describe('guest registration', () => {
  it('registers with no payment → Pending, issues receipt, hides internals', async () => {
    const e = await createEvent();
    const { guest, receipt } = await createGuest(e.id);
    expect(guest).toMatchObject({ amountPaid: 0, pendingAmount: 1500, paymentStatus: 'Pending', checkedInAt: null });
    expect(guest.guestCode).toMatch(/^RCG-\d{4}-\d{3,}$/);
    expect(guest.verificationToken).toMatch(/^[A-F0-9]{24}$/);
    expect(guest).not.toHaveProperty('ledgerVersion');
    expect(receipt).toMatchObject({ guestId: guest.id, amountPaid: 0, paymentId: null });
  });

  it('partial initial payment → Partially Paid with a TXN', async () => {
    const e = await createEvent();
    const { guest, receipt } = await createGuest(e.id, { initialPayment: 500 });
    expect(guest).toMatchObject({ amountPaid: 500, pendingAmount: 1000, paymentStatus: 'Partially Paid' });
    expect(receipt.transactionId).toMatch(/^TXN-\d{4}-\d{4,}$/);
    const payments = await api('get', `/guests/${guest.id}/payments`);
    expect(payments.body).toHaveLength(1);
  });

  it('initial payment equal to the fee → Paid', async () => {
    const e = await createEvent();
    const { guest } = await createGuest(e.id, { initialPayment: 1500 });
    expect(guest).toMatchObject({ pendingAmount: 0, paymentStatus: 'Paid' });
  });

  it('rejects an initial payment above the fee and stores nothing', async () => {
    const e = await createEvent();
    const body = guestBody(e.id, { initialPayment: 1500.01 });
    const res = await api('post', '/guests', body);
    expect(res.status).toBe(400);
    expect(res.body.error.fields.initialPayment).toBe('Payment cannot exceed the total event fee');
    const list = await api('get', '/guests');
    expect(list.body.some((g: { mobile: string }) => g.mobile === body.mobile)).toBe(false);
  });

  it.each([
    [{ fullName: '' }, 'fullName', 'Full name is required'],
    [{ fullName: 'A' }, 'fullName', 'Name is too short'],
    [{ fullName: 'Robert<script>' }, 'fullName', 'Use letters, spaces, dots and hyphens only'],
    [{ fullName: 'Agent 007' }, 'fullName', 'Use letters, spaces, dots and hyphens only'],
    [{ mobile: '' }, 'mobile', 'Mobile number is required'],
    [{ mobile: '98765' }, 'mobile', 'Mobile number must be 10 digits'],
    [{ mobile: '98765432101' }, 'mobile', 'Mobile number must be 10 digits'],
    [{ mobile: '5876543210' }, 'mobile', 'Enter a valid mobile number'],
    [{ countryCode: '+999' }, 'countryCode', 'Unsupported country code'],
    [{ gender: 'Robot' }, 'gender', 'Select a gender'],
    [{ totalFee: 0 }, 'totalFee', 'Event fee must be greater than 0'],
    [{ totalFee: 100.001 }, 'totalFee', 'Use at most 2 decimal places'],
    [{ initialPayment: -1 }, 'initialPayment', 'Enter a valid amount'],
    [{ initialPayment: 10.123 }, 'initialPayment', 'Use at most 2 decimal places'],
    [{ registrationDate: '2026-13-01' }, 'registrationDate', 'Registration date must be a valid date (yyyy-mm-dd)'],
    [{ eventId: 'abc' }, 'eventId', 'Invalid event'],
  ])('validates %j', async (patch, field, message) => {
    const e = await createEvent();
    const res = await api('post', '/guests', guestBody(e.id, patch));
    expect(res.status).toBe(400);
    expect(res.body.error.fields[field]).toBe(message);
  });

  it('rejects a registration date in the future', async () => {
    const e = await createEvent();
    const res = await api('post', '/guests', guestBody(e.id, { registrationDate: addDays(today, 5) }));
    expect(res.status).toBe(400);
    expect(res.body.error.fields.registrationDate).toMatch(/future/);
  });

  it('accepts unicode names, normalises spaces and formatted mobiles', async () => {
    const e = await createEvent();
    const m = mobile();
    const { guest } = await createGuest(e.id, { fullName: "  Zoë   D'Souza-Iyer  ", mobile: `${m.slice(0, 5)} ${m.slice(5)}` });
    expect(guest.fullName).toBe("Zoë D'Souza-Iyer");
    expect(guest.mobile).toBe(m);
  });

  it('applies per-country length rules', async () => {
    const e = await createEvent();
    expect((await api('post', '/guests', guestBody(e.id, { countryCode: '+971', mobile: '501234567' }))).status).toBe(201);
    const bad = await api('post', '/guests', guestBody(e.id, { countryCode: '+971', mobile: '5012345' }));
    expect(bad.body.error.fields.mobile).toBe('Mobile number must be 8–9 digits');
  });

  it('refuses unknown and closed events', async () => {
    const missing = await api('post', '/guests', guestBody('64b7f0f0f0f0f0f0f0f0f0f0'));
    expect(missing.status).toBe(400);
    expect(missing.body.error.fields.eventId).toBeTruthy();
    const closed = await createEvent({ registrationStatus: 'Closed' });
    const res = await api('post', '/guests', guestBody(closed.id));
    expect(res.status).toBe(400);
    expect(res.body.error.fields.eventId).toBe('Registrations are closed');
  });

  it('blocks a duplicate mobile for the same event but allows it for another event', async () => {
    const a = await createEvent();
    const b = await createEvent();
    const m = mobile();
    await createGuest(a.id, { mobile: m, fullName: 'First Person' });
    const dup = await api('post', '/guests', guestBody(a.id, { mobile: m }));
    expect(dup.status).toBe(409);
    expect(dup.body.error.fields.mobile).toMatch(/Already registered.*First Person/);
    expect((await api('post', '/guests', guestBody(b.id, { mobile: m }))).status).toBe(201);
  });

  it('only one of several simultaneous duplicate registrations succeeds, with no orphans', async () => {
    const e = await createEvent();
    const m = mobile();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => api('post', '/guests', guestBody(e.id, { mobile: m, initialPayment: 100 }))),
    );
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(4);
    const list = await api('get', '/guests');
    expect(list.body.filter((g: { mobile: string }) => g.mobile === m)).toHaveLength(1);
    const guestIds = new Set(list.body.map((g: { id: string }) => g.id));
    const [payments, receipts] = await Promise.all([api('get', '/payments'), api('get', '/receipts')]);
    expect(payments.body.every((p: { guestId: string }) => guestIds.has(p.guestId))).toBe(true);
    expect(receipts.body.every((r: { guestId: string }) => guestIds.has(r.guestId))).toBe(true);
  });

  it('generates unique guest codes under concurrency', async () => {
    const e = await createEvent();
    const results = await Promise.all(Array.from({ length: 6 }, () => api('post', '/guests', guestBody(e.id))));
    expect(results.every((r) => r.status === 201)).toBe(true);
    const codes = results.map((r) => r.body.guest.guestCode);
    expect(new Set(codes).size).toBe(codes.length);
  });
});

describe('guest updates & deletion', () => {
  it('cannot lower the fee below what was already paid', async () => {
    const e = await createEvent();
    const { guest } = await createGuest(e.id, { initialPayment: 1000 });
    const res = await api('put', `/guests/${guest.id}`, { ...guestBody(e.id), mobile: guest.mobile, totalFee: 999.99 });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.totalFee).toMatch(/already paid/);
  });

  it('lowering the fee to the paid amount flips to Paid; raising it reopens dues', async () => {
    const e = await createEvent();
    const { guest } = await createGuest(e.id, { initialPayment: 1000 });
    const base = { ...guestBody(e.id), mobile: guest.mobile };
    const paid = await api('put', `/guests/${guest.id}`, { ...base, totalFee: 1000 });
    expect(paid.body).toMatchObject({ paymentStatus: 'Paid', pendingAmount: 0 });
    const more = await api('put', `/guests/${guest.id}`, { ...base, totalFee: 2000 });
    expect(more.body).toMatchObject({ paymentStatus: 'Partially Paid', pendingAmount: 1000 });
  });

  it('renaming a guest updates the name on their payments', async () => {
    const e = await createEvent();
    const { guest } = await createGuest(e.id, { initialPayment: 100 });
    await api('put', `/guests/${guest.id}`, { ...guestBody(e.id), mobile: guest.mobile, fullName: 'New Name' });
    const payments = await api('get', `/guests/${guest.id}/payments`);
    expect(payments.body[0].guestName).toBe('New Name');
  });

  it('cannot change a guest to a number already registered for that event', async () => {
    const e = await createEvent();
    const a = await createGuest(e.id);
    const b = await createGuest(e.id);
    const res = await api('put', `/guests/${b.guest.id}`, { ...guestBody(e.id), mobile: a.guest.mobile });
    expect(res.status).toBe(409);
  });

  it('cannot move a guest to a closed event', async () => {
    const open = await createEvent();
    const closed = await createEvent({ registrationStatus: 'Closed' });
    const { guest } = await createGuest(open.id);
    const res = await api('put', `/guests/${guest.id}`, { ...guestBody(closed.id), mobile: guest.mobile });
    expect(res.status).toBe(400);
  });

  it('delete cascades to payments and receipts; second delete is 404', async () => {
    const e = await createEvent();
    const { guest } = await createGuest(e.id, { initialPayment: 200 });
    await pay(guest.id, 300);
    expect((await api('delete', `/guests/${guest.id}`)).status).toBe(204);
    expect((await api('get', `/guests/${guest.id}`)).status).toBe(404);
    const [payments, receipts] = await Promise.all([api('get', '/payments'), api('get', '/receipts')]);
    expect(payments.body.some((p: { guestId: string }) => p.guestId === guest.id)).toBe(false);
    expect(receipts.body.some((r: { guestId: string }) => r.guestId === guest.id)).toBe(false);
    expect((await api('delete', `/guests/${guest.id}`)).status).toBe(404);
  });

  it('404s for a well-formed but unknown id and for malformed ids', async () => {
    expect((await api('get', '/guests/64b7f0f0f0f0f0f0f0f0f0f0')).status).toBe(404);
    expect((await api('get', '/guests/%24where')).status).toBe(404);
    expect((await api('put', '/guests/xyz', {})).status).toBe(404);
  });
});

describe('attendance', () => {
  it('checks in once, rejects a second check-in, and undoes', async () => {
    const e = await createEvent();
    const { guest } = await createGuest(e.id);
    const first = await api('post', `/guests/${guest.id}/check-in`);
    expect(first.status).toBe(200);
    expect(Date.parse(first.body.checkedInAt)).not.toBeNaN();
    expect((await api('post', `/guests/${guest.id}/check-in`)).status).toBe(409);
    const undo = await api('delete', `/guests/${guest.id}/check-in`);
    expect(undo.body.checkedInAt).toBeNull();
    expect((await api('delete', `/guests/${guest.id}/check-in`)).status).toBe(409);
  });

  it('simultaneous check-ins: exactly one wins', async () => {
    const e = await createEvent();
    const { guest } = await createGuest(e.id);
    const res = await Promise.all(Array.from({ length: 5 }, () => api('post', `/guests/${guest.id}/check-in`)));
    expect(res.filter((r) => r.status === 200)).toHaveLength(1);
    expect(res.filter((r) => r.status === 409)).toHaveLength(4);
  });

  it('allows check-in with dues (the UI warns) and 404s for unknown guests', async () => {
    const e = await createEvent();
    const { guest } = await createGuest(e.id);
    expect((await api('post', `/guests/${guest.id}/check-in`)).status).toBe(200);
    expect((await api('post', '/guests/64b7f0f0f0f0f0f0f0f0f0f0/check-in')).status).toBe(404);
  });
});
