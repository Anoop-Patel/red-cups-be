import { describe, expect, it } from 'vitest';
import { addDays, api, createEvent, createGuest, pay, today } from './helpers.js';

const newGuest = async (over: Record<string, unknown> = {}) => {
  const e = await createEvent();
  return (await createGuest(e.id, over)).guest;
};

describe('payments', () => {
  it('records an installment, updates the balance and issues a receipt', async () => {
    const g = await newGuest({ initialPayment: 500 });
    const res = await pay(g.id, 400, { method: 'Cash', notes: 'second' });
    expect(res.status).toBe(201);
    expect(res.body.payment).toMatchObject({ amount: 400, method: 'Cash', guestId: g.id });
    expect(res.body.guest).toMatchObject({ amountPaid: 900, pendingAmount: 600, paymentStatus: 'Partially Paid' });
    expect(res.body.receipt).toMatchObject({ amountPaid: 900, paymentId: res.body.payment.id });
  });

  it.each([
    [0, 'Amount must be greater than 0'],
    [-50, 'Amount must be greater than 0'],
    [10.005, 'Use at most 2 decimal places'],
    ['100', 'Amount must be a number'],
    [null, 'Amount must be a number'],
  ])('rejects amount %j', async (amount, message) => {
    const g = await newGuest();
    const res = await pay(g.id, amount);
    expect(res.status).toBe(400);
    expect(res.body.error.fields.amount).toBe(message);
  });

  it('rejects an amount above the pending balance with the exact message', async () => {
    const g = await newGuest({ initialPayment: 500 });
    const res = await pay(g.id, 1000.01);
    expect(res.status).toBe(400);
    expect(res.body.error.fields.amount).toBe('Cannot exceed the pending amount of ₹1,000');
  });

  it('accepts exactly the pending amount → Paid, then refuses further payments', async () => {
    const g = await newGuest({ initialPayment: 500 });
    const ok = await pay(g.id, 1000);
    expect(ok.body.guest).toMatchObject({ paymentStatus: 'Paid', pendingAmount: 0 });
    const more = await pay(g.id, 0.01);
    expect(more.status).toBe(400);
    expect(more.body.error.fields.amount).toBe('This guest has already paid in full');
  });

  it('has no floating point drift (0.1 + 0.2, ten 0.1 installments)', async () => {
    const e = await createEvent({ fee: 0.3 });
    const { guest } = await createGuest(e.id, { totalFee: 0.3 });
    await pay(guest.id, 0.1);
    const r = await pay(guest.id, 0.2);
    expect(r.body.guest).toMatchObject({ amountPaid: 0.3, pendingAmount: 0, paymentStatus: 'Paid' });

    const g2 = (await createGuest(e.id, { totalFee: 1 })).guest;
    for (let i = 0; i < 10; i++) expect((await pay(g2.id, 0.1)).status).toBe(201);
    const final = await api('get', `/guests/${g2.id}`);
    expect(final.body).toMatchObject({ amountPaid: 1, pendingAmount: 0, paymentStatus: 'Paid' });
  });

  it('rejects future dates, impossible dates, unknown methods and long notes', async () => {
    const g = await newGuest();
    expect((await pay(g.id, 10, { paymentDate: addDays(today, 3) })).body.error.fields.paymentDate).toMatch(/future/);
    expect((await pay(g.id, 10, { paymentDate: '2026-02-29' })).body.error.fields.paymentDate).toBeTruthy();
    expect((await pay(g.id, 10, { method: 'Crypto' })).body.error.fields.method).toBe('Select a payment method');
    expect((await pay(g.id, 10, { notes: 'x'.repeat(201) })).body.error.fields.notes).toBeTruthy();
  });

  it('404s for an unknown guest and 400s for a malformed guest id', async () => {
    expect((await pay('64b7f0f0f0f0f0f0f0f0f0f0', 10)).status).toBe(404);
    expect((await pay('nope', 10)).status).toBe(400);
  });

  it('concurrent payments can never overpay', async () => {
    const g = await newGuest(); // fee 1500
    const results = await Promise.all(Array.from({ length: 4 }, () => pay(g.id, 1000)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 400)).toHaveLength(3);
    const final = await api('get', `/guests/${g.id}`);
    expect(final.body).toMatchObject({ amountPaid: 1000, pendingAmount: 500 });
  });

  it('concurrent small payments all land and the balance adds up', async () => {
    const g = await newGuest();
    const results = await Promise.all(Array.from({ length: 5 }, () => pay(g.id, 100)));
    expect(results.every((r) => r.status === 201)).toBe(true);
    const final = await api('get', `/guests/${g.id}`);
    expect(final.body).toMatchObject({ amountPaid: 500, pendingAmount: 1000 });
    const txns = results.map((r) => r.body.payment.transactionId);
    expect(new Set(txns).size).toBe(5);
  });

  it('editing a payment re-checks against the balance excluding itself', async () => {
    const g = await newGuest({ initialPayment: 500 });
    const p = (await pay(g.id, 500)).body.payment;
    const body = { amount: 1000, method: 'UPI', paymentDate: today, notes: '' };
    const ok = await api('put', `/payments/${p.id}`, body);
    expect(ok.status).toBe(200);
    expect(ok.body.guest).toMatchObject({ amountPaid: 1500, paymentStatus: 'Paid' });
    const over = await api('put', `/payments/${p.id}`, { ...body, amount: 1000.01 });
    expect(over.status).toBe(400);
    expect(over.body.error.fields.amount).toBe('Cannot exceed the pending amount of ₹1,000');
  });

  it('editing cannot move a payment to another guest', async () => {
    const g = await newGuest();
    const other = await newGuest();
    const p = (await pay(g.id, 100)).body.payment;
    const res = await api('put', `/payments/${p.id}`, { guestId: other.id, amount: 100, method: 'UPI', paymentDate: today });
    expect(res.status).toBe(200);
    expect(res.body.payment.guestId).toBe(g.id);
  });

  it('deleting a payment recalculates the balance back to Pending', async () => {
    const g = await newGuest();
    const p = (await pay(g.id, 1500)).body.payment;
    const del = await api('delete', `/payments/${p.id}`);
    expect(del.status).toBe(200);
    expect(del.body.guest).toMatchObject({ amountPaid: 0, pendingAmount: 1500, paymentStatus: 'Pending' });
    expect((await api('delete', `/payments/${p.id}`)).status).toBe(404);
    expect((await api('put', `/payments/${p.id}`, { amount: 1, method: 'UPI', paymentDate: today })).status).toBe(404);
  });

  it('lists newest first and supports limit/offset with sane bounds', async () => {
    const all = await api('get', '/payments');
    expect(all.status).toBe(200);
    const dates = all.body.map((p: { paymentDate: string }) => p.paymentDate);
    expect([...dates].sort().reverse()).toEqual(dates);
    const page = await api('get', '/payments?limit=2&offset=1');
    expect(page.body).toHaveLength(2);
    expect(page.body[0].id).toBe(all.body[1].id);
    expect((await api('get', '/payments?limit=-5&offset=abc')).status).toBe(200);
  });
});
