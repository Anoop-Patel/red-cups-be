import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { api, app } from './helpers.js';

describe('auth', () => {
  it('logs in with the bootstrap admin and never returns the hash', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTypeOf('string');
    expect(res.body.admin).toMatchObject({ email: env.ADMIN_EMAIL, role: 'admin' });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
  });

  it('accepts email in any case with surrounding spaces', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: `  ${env.ADMIN_EMAIL.toUpperCase()} `, password: env.ADMIN_PASSWORD });
    expect(res.status).toBe(200);
  });

  it('rejects a wrong password and an unknown email with the same message', async () => {
    const a = await request(app).post('/api/auth/login').send({ email: env.ADMIN_EMAIL, password: 'wrong-password' });
    const b = await request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'whatever' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error.message).toBe(b.body.error.message);
    expect(a.body.error.message).toBe('Incorrect email/mobile or password');
  });

  it('validates the login body', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'not-an-email' });
    expect(res.status).toBe(400);
    expect(res.body.error.fields).toMatchObject({ identifier: 'Enter a valid email or 10-digit mobile number', password: expect.any(String) });
  });

  it('returns 400 for malformed JSON', async () => {
    const res = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it.each([
    ['no header', undefined],
    ['empty bearer', 'Bearer '],
    ['garbage token', 'Bearer abc.def.ghi'],
    ['wrong scheme', 'Basic YWRtaW46YWRtaW4='],
  ])('blocks admin routes with %s', async (_label, header) => {
    const req = request(app).get('/api/guests');
    const res = header ? await req.set('Authorization', header) : await req;
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects a token signed with another secret', async () => {
    const forged = jwt.sign({ sub: '000000000000000000000000', email: 'x@y.z', role: 'admin' }, 'some-other-secret-value');
    const res = await request(app).get('/api/guests').set('Authorization', `Bearer ${forged}`);
    expect(res.status).toBe(401);
  });

  it('rejects an expired token', async () => {
    const expired = jwt.sign(
      { sub: '000000000000000000000000', email: 'x@y.z', role: 'admin', exp: Math.floor(Date.now() / 1000) - 60 },
      env.JWT_SECRET,
    );
    const res = await request(app).get('/api/guests').set('Authorization', `Bearer ${expired}`);
    expect(res.status).toBe(401);
  });

  it('rejects a valid token whose admin no longer exists on /auth/me', async () => {
    const ghost = jwt.sign({ sub: '000000000000000000000000', email: 'x@y.z', role: 'admin' }, env.JWT_SECRET);
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${ghost}`);
    expect(res.status).toBe(401);
  });

  it('health is public; unknown routes are 401 anonymously (no route discovery) and JSON 404s when signed in', async () => {
    expect((await request(app).get('/api/health')).body).toMatchObject({ status: 'ok', db: 'up' });
    expect((await request(app).get('/api/nope')).status).toBe(401);
    const nf = await api('get', '/nope');
    expect(nf.status).toBe(404);
    expect(nf.body.error.code).toBe('NOT_FOUND');
    expect((await request(app).get('/not-api')).status).toBe(404);
  });
});
