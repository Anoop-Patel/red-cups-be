import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { app } from './helpers.js';

const loginWith = (body: Record<string, unknown>) => request(app).post('/api/auth/login').send(body);
const changePw = (token: string, body: Record<string, unknown>) =>
  request(app).post('/api/auth/change-password').set('Authorization', `Bearer ${token}`).send(body);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.runIf(!!env.ADMIN_MOBILE)('login with mobile number', () => {
  const m = env.ADMIN_MOBILE!;

  it.each([m, `+91 ${m.slice(0, 5)} ${m.slice(5)}`, `91${m}`, `0${m}`, ` ${m} `])('accepts %s', async (identifier) => {
    const res = await loginWith({ identifier, password: env.ADMIN_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.admin.mobile).toBe(m);
  });

  it('still accepts email via both `identifier` and the legacy `email` field', async () => {
    expect((await loginWith({ identifier: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD })).status).toBe(200);
    expect((await loginWith({ email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD })).status).toBe(200);
  });

  it.each([
    [{ identifier: m, password: 'wrong-password' }, 401],
    [{ identifier: '9000000000', password: env.ADMIN_PASSWORD }, 401],
    [{ identifier: '12345', password: env.ADMIN_PASSWORD }, 400],
    [{ identifier: '', password: env.ADMIN_PASSWORD }, 400],
    [{ identifier: { $ne: null }, password: env.ADMIN_PASSWORD }, 400],
  ])('rejects %j with %i', async (body, status) => {
    expect((await loginWith(body)).status).toBe(status);
  });
});

describe('change password', () => {
  it('validates input and the current password', async () => {
    const { token } = (await loginWith({ identifier: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD })).body;
    const cases: [Record<string, unknown>, string, string][] = [
      [{ currentPassword: '', newPassword: 'abcdefgh1', confirmPassword: 'abcdefgh1' }, 'currentPassword', 'Enter your current password'],
      [{ currentPassword: env.ADMIN_PASSWORD, newPassword: 'short', confirmPassword: 'short' }, 'newPassword', 'Use at least 8 characters'],
      [{ currentPassword: env.ADMIN_PASSWORD, newPassword: ' padded-pass ', confirmPassword: ' padded-pass ' }, 'newPassword', 'Password cannot start or end with a space'],
      [{ currentPassword: env.ADMIN_PASSWORD, newPassword: 'abcdefgh1', confirmPassword: 'abcdefgh2' }, 'confirmPassword', 'Passwords do not match'],
      [{ currentPassword: env.ADMIN_PASSWORD, newPassword: env.ADMIN_PASSWORD, confirmPassword: env.ADMIN_PASSWORD }, 'newPassword', 'Choose a password different from the current one'],
      [{ currentPassword: 'not-the-password', newPassword: 'abcdefgh1', confirmPassword: 'abcdefgh1' }, 'currentPassword', 'Current password is incorrect'],
    ];
    for (const [body, field, message] of cases) {
      const res = await changePw(token, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.fields[field]).toBe(message);
    }
    // nothing changed: the original password still works
    expect((await loginWith({ identifier: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD })).status).toBe(200);
  });

  it('requires authentication', async () => {
    const res = await request(app).post('/api/auth/change-password').send({ currentPassword: 'x', newPassword: 'abcdefgh1', confirmPassword: 'abcdefgh1' });
    expect(res.status).toBe(401);
  });

  it('changes the password, signs out older sessions, keeps the new one working, and can be changed back', async () => {
    const oldSession = (await loginWith({ identifier: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD })).body.token;
    await wait(1100); // tokens carry whole-second timestamps
    const current = (await loginWith({ identifier: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD })).body.token;
    await wait(1100);

    const next = 'N3w-Secret-Pass';
    const res = await changePw(current, { currentPassword: env.ADMIN_PASSWORD, newPassword: next, confirmPassword: next });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTypeOf('string');
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash/);

    // the token returned by the change keeps this device signed in
    expect((await request(app).get('/api/guests').set('Authorization', `Bearer ${res.body.token}`)).status).toBe(200);
    // sessions from before the change are signed out
    expect((await request(app).get('/api/guests').set('Authorization', `Bearer ${oldSession}`)).status).toBe(401);
    expect((await request(app).get('/api/guests').set('Authorization', `Bearer ${current}`)).status).toBe(401);
    // old password no longer works, new one does (by email and by mobile)
    expect((await loginWith({ identifier: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD })).status).toBe(401);
    expect((await loginWith({ identifier: env.ADMIN_EMAIL, password: next })).status).toBe(200);
    if (env.ADMIN_MOBILE) expect((await loginWith({ identifier: env.ADMIN_MOBILE, password: next })).status).toBe(200);

    // restore, so other suites keep working
    const back = await changePw(res.body.token, { currentPassword: next, newPassword: env.ADMIN_PASSWORD, confirmPassword: env.ADMIN_PASSWORD });
    expect(back.status).toBe(200);
    expect((await loginWith({ identifier: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD })).status).toBe(200);
  });
});
