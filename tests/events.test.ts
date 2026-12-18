import { describe, expect, it } from 'vitest';
import { addDays, api, createEvent, createGuest, today } from './helpers.js';

describe('events', () => {
  it('creates an event and returns rupees + string id', async () => {
    const e = await createEvent({ fee: 1999.5, name: '  Spaced Name  ' });
    expect(e).toMatchObject({ fee: 1999.5, name: 'Spaced Name', registrationStatus: 'Open' });
    expect(e.id).toMatch(/^[a-f\d]{24}$/);
    expect(e).not.toHaveProperty('_id');
  });

  it.each([
    [{ name: '' }, 'name'],
    [{ name: '   ' }, 'name'],
    [{ fee: 0 }, 'fee'],
    [{ fee: -10 }, 'fee'],
    [{ fee: 10.555 }, 'fee'],
    [{ fee: '1500' }, 'fee'],
    [{ date: '2026-02-30' }, 'date'],
    [{ date: '18/12/2026' }, 'date'],
    [{ venue: '' }, 'venue'],
    [{ registrationStatus: 'Maybe' }, 'registrationStatus'],
  ])('rejects invalid %j', async (patch, field) => {
    const res = await api('post', '/events', { name: 'X', date: addDays(today, 5), venue: 'V', fee: 100, ...patch });
    expect(res.status).toBe(400);
    expect(res.body.error.fields[field]).toBeTruthy();
  });

  it('updates, and 404s for unknown or malformed ids', async () => {
    const e = await createEvent();
    const up = await api('put', `/events/${e.id}`, {
      name: 'Renamed',
      date: addDays(today, 3),
      venue: 'New',
      fee: 900,
      registrationStatus: 'Closed',
    });
    expect(up.status).toBe(200);
    expect(up.body).toMatchObject({ name: 'Renamed', fee: 900, registrationStatus: 'Closed' });
    expect((await api('get', '/events/64b7f0f0f0f0f0f0f0f0f0f0')).status).toBe(404);
    expect((await api('get', '/events/not-an-id')).status).toBe(404);
    expect((await api('delete', '/events/123')).status).toBe(404);
  });

  it('blocks deleting an event that has guests, allows it once empty', async () => {
    const e = await createEvent();
    const { guest } = await createGuest(e.id);
    const blocked = await api('delete', `/events/${e.id}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.message).toMatch(/1 registered guest/);
    expect((await api('delete', `/guests/${guest.id}`)).status).toBe(204);
    expect((await api('delete', `/events/${e.id}`)).status).toBe(204);
    expect((await api('get', `/events/${e.id}`)).status).toBe(404);
  });
});
