import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { PASSWORD, resetDb } from './helpers.js';

let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  app = await buildApp({ rateLimit: false });
});
beforeEach(resetDb);
afterAll(() => app.close());

const post = (url: string, payload: object, token?: string) =>
  app.inject({
    method: 'POST',
    url: `/api/v1${url}`,
    payload,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
const me = (token: string) =>
  app.inject({ url: '/api/v1/auth/me', headers: { authorization: `Bearer ${token}` } });
const login = async (name: string) =>
  (await post('/auth/login', { login: name, password: PASSWORD })).json();

describe('login', () => {
  it('returns tokens and the user, without the password hash', async () => {
    const res = await post('/auth/login', { login: ' Admin ', password: PASSWORD });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ user: { login: 'admin', role: 'ADMIN', shop: null } });
    expect(res.body).not.toMatch(/hash|argon2/i);
  });

  it('returns the shop of a cashier', async () => {
    expect((await login('kassa1')).user.shop.name).toBe('Магазин №1');
  });

  it('gives the same answer for a wrong password, unknown login and disabled user', async () => {
    await prisma.user.update({ where: { login: 'kassa2' }, data: { isActive: false } });
    const answers = await Promise.all([
      post('/auth/login', { login: 'admin', password: 'wrong' }),
      post('/auth/login', { login: 'nobody', password: PASSWORD }),
      post('/auth/login', { login: 'kassa2', password: PASSWORD }),
    ]);
    for (const res of answers) {
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual(answers[0].json());
      expect(res.json().error.code).toBe('INVALID_CREDENTIALS');
    }
  });

  it('reports invalid fields by path', async () => {
    const res = await post('/auth/login', { login: 'admin' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ path: 'password', message: 'Обязательное поле' }],
    });
  });
});

describe('refresh and logout', () => {
  it('rotates the token and stores only its hash', async () => {
    const { refreshToken } = await login('admin');
    const res = await post('/auth/refresh', { refreshToken });
    expect(res.statusCode).toBe(200);
    const next = res.json();
    expect(next.refreshToken).not.toBe(refreshToken);
    expect((await me(next.accessToken)).statusCode).toBe(200);
    expect((await post('/auth/refresh', { refreshToken })).statusCode).toBe(401);
    expect(await prisma.refreshToken.count({ where: { tokenHash: refreshToken } })).toBe(0);
  });

  it('lets only one of two parallel refreshes win', async () => {
    const { refreshToken } = await login('admin');
    const results = await Promise.all([
      post('/auth/refresh', { refreshToken }),
      post('/auth/refresh', { refreshToken }),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 401]);
  });

  it('rejects an expired refresh token', async () => {
    const { refreshToken } = await login('admin');
    await prisma.refreshToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await post('/auth/refresh', { refreshToken })).statusCode).toBe(401);
  });

  it('logout revokes the refresh token, but not one of another user', async () => {
    const admin = await login('admin');
    const cashier = await login('kassa1');
    const foreign = { refreshToken: admin.refreshToken };
    expect((await post('/auth/logout', foreign, cashier.accessToken)).statusCode).toBe(204);
    const own = { refreshToken: cashier.refreshToken };
    expect((await post('/auth/logout', own, cashier.accessToken)).statusCode).toBe(204);
    expect((await post('/auth/refresh', own)).statusCode).toBe(401);
    expect((await post('/auth/refresh', foreign)).statusCode).toBe(200);
  });
});

describe('access token', () => {
  it('stops working as soon as the user is disabled', async () => {
    const { accessToken, refreshToken } = await login('kassa1');
    expect((await me(accessToken)).statusCode).toBe(200);
    await prisma.user.update({ where: { login: 'kassa1' }, data: { isActive: false } });
    expect((await me(accessToken)).statusCode).toBe(401);
    expect((await post('/auth/refresh', { refreshToken })).statusCode).toBe(401);
  });

  it('rejects missing, expired and foreign tokens', async () => {
    const { user } = await login('admin');
    const secret = 'test-access-secret-at-least-32-chars-long';
    const expired = jwt.sign({}, secret, { subject: user.id, expiresIn: -1 });
    const foreign = jwt.sign({}, 'x'.repeat(32), { subject: user.id });
    const unsigned = jwt.sign({}, '', { subject: user.id, algorithm: 'none' });
    for (const token of ['', 'garbage', expired, foreign, unsigned]) {
      const res = await me(token);
      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe('UNAUTHORIZED');
    }
  });
});
