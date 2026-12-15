import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import type { AuthService, AuthSession } from '../../src/services/auth.service';
import type { createRateLimiters } from '../../src/services/rate-limit.service';

const allowedOrigin = 'http://localhost:5181';
const secondAllowedOrigin = 'https://admin.example.test';
const secret = 'smart-stock-http-test-secret-with-at-least-32-bytes';
process.env.NODE_ENV = 'test';
process.env.COOKIE_SECURE = 'true';
process.env.CORS_ORIGINS = `${allowedOrigin}, ${secondAllowedOrigin}`;
process.env.JWT_ACCESS_SECRET = secret;
// Prevent model imports from inheriting any real DB configuration; this suite never queries SQL.
process.env.DB_NAME = 'sentinel_http_test_unused';
process.env.DB_USER = 'sentinel_http_test_unused';
process.env.DB_PASSWORD = 'not-a-real-password';
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';

const user = {
  id: '17', displayName: 'Test Staff', email: 'staff@example.test', status: 'ACTIVE',
  roles: ['STOCK_STAFF'], permissions: ['products.read'], warehouseIds: ['3'],
};
let sessionNumber = 0;
const sessions: AuthSession[] = [];
const calls: { refresh: string[]; logout: Array<{ userId: string; sessionId: string }> } = { refresh: [], logout: [] };

function newSession(): AuthSession {
  sessionNumber += 1;
  const sessionId = `test-session-${sessionNumber}`;
  const session: AuthSession = {
    accessToken: jwt.sign({ tokenUse: 'access' }, secret, {
      algorithm: 'HS256', issuer: 'smart-stock', subject: user.id, jwtid: sessionId, expiresIn: 600,
    }),
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    user,
    refreshToken: randomBytes(48).toString('base64url'),
    refreshExpiresAt: new Date(Date.now() + 14 * 86_400_000),
    csrfToken: randomBytes(32).toString('base64url'),
  };
  sessions.push(session);
  return session;
}

const fakeAuthService = {
  login: async () => newSession(),
  refresh: async (token: string | undefined) => {
    calls.refresh.push(token ?? '');
    return newSession();
  },
  logout: async (userId: string, sessionId: string) => { calls.logout.push({ userId, sessionId }); },
  getCurrentUser: async () => user,
  resolveAccessContext: async (identity: { userId: string; sessionId: string }) => ({
    userId: identity.userId, roleIds: ['4'], permissions: ['products.read', 'categories.create', 'categories.update', 'warehouses.manage'], warehouseIds: ['3'],
    isSystemAdmin: false, sessionId: identity.sessionId,
  }),
} as unknown as AuthService;
const passThrough = (_req: unknown, _res: unknown, next: (error?: unknown) => void) => next();
const rateLimiters = { api: passThrough, login: passThrough, refresh: passThrough } as unknown as ReturnType<typeof createRateLimiters>;
let server: Server;
let baseUrl = '';

before(async () => {
  const { createApp } = await import('../../src/app');
  const app = createApp({ authService: fakeAuthService, rateLimiters, readinessCheck: async () => {} });
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});
after(async () => {
  if (server?.listening) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

async function send(path: string, init: RequestInit = {}) {
  const response = await fetch(`${baseUrl}${path}`, init);
  const raw = await response.text();
  let json: unknown;
  try { json = raw ? JSON.parse(raw) : undefined; } catch { json = undefined; }
  return { response, json: json as any };
}

function csrfHeaders(session: AuthSession, accessToken?: string): HeadersInit {
  return {
    Origin: allowedOrigin,
    Cookie: `smart_stock_refresh=${encodeURIComponent(session.refreshToken)}; csrfToken=${encodeURIComponent(session.csrfToken)}`,
    'X-CSRF-Token': session.csrfToken,
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
  };
}

describe('auth HTTP boundary integration (auth service stub; no DB)', () => {
  it('serves live and ready health checks', async () => {
    const live = await send('/health/live');
    const ready = await send('/health/ready');
    assert.equal(live.response.status, 200);
    assert.deepEqual(live.json, { data: { status: 'ok' } });
    assert.equal(ready.response.status, 200);
    assert.deepEqual(ready.json, { data: { status: 'ready' } });
  });

  it('rejects missing and invalid access tokens with the documented error envelope', async () => {
    const missing = await send('/api/v1/auth/me');
    assert.equal(missing.response.status, 401);
    assert.equal(missing.json?.error?.code, 'UNAUTHENTICATED');
    assert.equal(typeof missing.json?.requestId, 'string', JSON.stringify(missing.json));

    const invalid = await send('/api/v1/auth/me', { headers: { Authorization: 'Bearer invalid-token' } });
    assert.equal(invalid.response.status, 401);
    assert.equal(invalid.json?.error?.code, 'INVALID_TOKEN');
  });

  it('returns validation envelopes before master and location controllers can reach SQL', async () => {
    const session = newSession();
    const headers = { Authorization: `Bearer ${session.accessToken}`, 'Content-Type': 'application/json' };
    const invalidCreate = await send('/api/v1/categories', { method: 'POST', headers, body: JSON.stringify({ name: 'Missing code' }) });
    const emptyUpdate = await send('/api/v1/categories/1', { method: 'PATCH', headers, body: '{}' });
    const invalidLocation = await send('/api/v1/warehouses/3/locations', { method: 'POST', headers, body: JSON.stringify({ code: '' }) });
    const emptyLocationUpdate = await send('/api/v1/locations/1', { method: 'PATCH', headers, body: '{}' });

    for (const result of [invalidCreate, emptyUpdate, invalidLocation, emptyLocationUpdate]) {
      assert.equal(result.response.status, 400);
      assert.equal(result.json?.error?.code, 'VALIDATION_ERROR');
      assert.equal(typeof result.json?.requestId, 'string');
    }
  });

  it('keeps refresh credentials out of JSON and sets the documented cookie attributes', async () => {
    const result = await send('/api/v1/auth/login', {
      method: 'POST', headers: { Origin: allowedOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'staff@example.test', password: 'password' }),
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.json?.data?.user?.id, user.id);
    assert.equal('refreshToken' in result.json.data, false);
    assert.equal('csrfToken' in result.json.data, false);
    assert.equal('refreshToken' in result.json.data.user, false);

    const cookies = result.response.headers.getSetCookie();
    const refreshCookie = cookies.find((cookie) => cookie.startsWith('smart_stock_refresh='));
    const csrfCookie = cookies.find((cookie) => cookie.startsWith('csrfToken='));
    assert.ok(refreshCookie);
    assert.ok(csrfCookie);
    assert.match(refreshCookie, /Path=\/api\/v1\/auth/i);
    assert.match(refreshCookie, /Secure/i);
    assert.match(refreshCookie, /SameSite=Strict/i);
    assert.match(refreshCookie, /HttpOnly/i);
    assert.match(csrfCookie, /Path=\//i);
    assert.doesNotMatch(csrfCookie, /Path=\/api\/v1\/auth/i);
    assert.match(csrfCookie, /Secure/i);
    assert.match(csrfCookie, /SameSite=Strict/i);
    assert.doesNotMatch(csrfCookie, /HttpOnly/i);
  });

  it('requires CSRF before refreshing, then rotates the cookie without exposing the new refresh token', async () => {
    const prior = newSession();
    const denied = await send('/api/v1/auth/refresh', {
      method: 'POST', headers: { Origin: allowedOrigin, 'Content-Type': 'application/json' }, body: '{}',
    });
    assert.equal(denied.response.status, 403);
    assert.equal(denied.json?.error?.code, 'CSRF_TOKEN_REQUIRED');
    assert.equal(calls.refresh.length, 0);

    const response = await send('/api/v1/auth/refresh', {
      method: 'POST', headers: { ...csrfHeaders(prior), 'Content-Type': 'application/json' }, body: '{}',
    });
    assert.equal(response.response.status, 200);
    assert.equal(calls.refresh.at(-1), prior.refreshToken);
    assert.equal('refreshToken' in response.json.data, false);
    const rotatedCookie = response.response.headers.getSetCookie().find((cookie) => cookie.startsWith('smart_stock_refresh='));
    assert.ok(rotatedCookie);
    assert.notEqual(decodeURIComponent(rotatedCookie.split(';', 1)[0].split('=', 2)[1]), prior.refreshToken);
  });

  it('serves current user with a valid bearer token and logs out with CSRF protection', async () => {
    const login = await send('/api/v1/auth/login', {
      method: 'POST', headers: { Origin: allowedOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'staff@example.test', password: 'password' }),
    });
    const session = sessions.at(-1)!;
    const me = await send('/api/v1/auth/me', { headers: { Authorization: `Bearer ${session.accessToken}` } });
    assert.equal(me.response.status, 200);
    assert.deepEqual(me.json?.data, user);

    const logout = await send('/api/v1/auth/logout', {
      method: 'POST', headers: { ...csrfHeaders(session, session.accessToken), 'Content-Type': 'application/json' }, body: '{}',
    });
    assert.equal(logout.response.status, 204);
    assert.deepEqual(calls.logout.at(-1), { userId: user.id, sessionId: String(jwt.decode(session.accessToken)?.jti) });
    assert.ok(logout.response.headers.getSetCookie().some((cookie) => cookie.startsWith('smart_stock_refresh=') && /(?:Max-Age=0|Expires=Thu, 01 Jan 1970)/i.test(cookie)));
    assert.ok(logout.response.headers.getSetCookie().some((cookie) => cookie.startsWith('csrfToken=') && /Path=\//i.test(cookie) && /(?:Max-Age=0|Expires=Thu, 01 Jan 1970)/i.test(cookie)));
    assert.ok(login.response.ok);
  });

  it('rejects logout without a CSRF header and does not revoke the session', async () => {
    const session = newSession();
    const previousLogoutCount = calls.logout.length;
    const denied = await send('/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        Origin: allowedOrigin,
        Cookie: `csrfToken=${encodeURIComponent(session.csrfToken)}`,
        Authorization: `Bearer ${session.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });

    assert.equal(denied.response.status, 403);
    assert.equal(denied.json?.error?.code, 'CSRF_TOKEN_REQUIRED');
    assert.equal(calls.logout.length, previousLogoutCount);
  });

  it('does not grant CORS access to an unlisted origin', async () => {
    const denied = await send('/api/v1/health', { headers: { Origin: 'https://untrusted.example' } });
    assert.equal(denied.response.status, 200);
    assert.equal(denied.response.headers.get('access-control-allow-origin'), null);
    assert.deepEqual(denied.json?.data, { status: 'ok' });
  });

  it('does not emit CORS access headers when the origin is missing', async () => {
    const noOrigin = await send('/api/v1/health');
    assert.equal(noOrigin.response.status, 200);
    assert.equal(noOrigin.response.headers.get('access-control-allow-origin'), null);
  });

  it('grants CORS access to the configured origin', async () => {
    const allowed = await send('/api/v1/health', { headers: { Origin: allowedOrigin } });
    assert.equal(allowed.response.status, 200);
    assert.equal(allowed.response.headers.get('access-control-allow-origin'), allowedOrigin);
    assert.equal(allowed.response.headers.get('access-control-allow-credentials'), 'true');
  });

  it('grants CORS access to each origin in the comma-separated allowlist', async () => {
    const allowed = await send('/api/v1/health', { headers: { Origin: secondAllowedOrigin } });
    assert.equal(allowed.response.status, 200);
    assert.equal(allowed.response.headers.get('access-control-allow-origin'), secondAllowedOrigin);
    assert.equal(allowed.response.headers.get('access-control-allow-credentials'), 'true');
  });
});
