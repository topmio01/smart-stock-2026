import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import dotenv from 'dotenv';

dotenv.config({ path: resolve(process.cwd(), '../.env') });

const enabled = process.env.SMART_STOCK_PHASE5_READ_TESTS === 'true';
const baseUrl = 'http://127.0.0.1:3101';
const origin = 'http://localhost:8081';
type Session = { accessToken: string; refreshCookie: string; csrfCookie: string; csrfToken: string };
let session: Session;

async function request(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('Origin', origin);
  headers.set('Authorization', `Bearer ${session.accessToken}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  const text = await response.text();
  let json: any;
  try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
  return { response, json };
}

describe('Phase 5 read-only API smoke (smart-stock-local)', { skip: !enabled }, () => {
  before(async () => {
    assert.ok(process.env.SMART_STOCK_DEMO_PASSWORD, 'The local .env must provide the seeded demo password');
    const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'super_admin@smart-stock.local', password: process.env.SMART_STOCK_DEMO_PASSWORD }),
    });
    const text = await response.text();
    let json: any;
    try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
    assert.equal(response.status, 200, `Seeded admin login failed (${response.status} ${json?.error?.code ?? ''})`);
    const cookies = response.headers.getSetCookie();
    const refreshCookie = cookies.find((value) => value.startsWith('smart_stock_refresh='))?.split(';', 1)[0];
    const csrfCookie = cookies.find((value) => value.startsWith('csrfToken='))?.split(';', 1)[0];
    assert.ok(refreshCookie, 'Login should set a refresh cookie');
    assert.ok(csrfCookie, 'Login should set a CSRF cookie');
    session = { accessToken: json.data.accessToken, refreshCookie, csrfCookie, csrfToken: decodeURIComponent(csrfCookie.slice('csrfToken='.length)) };
    assert.ok(json.data.user.roles.includes('SUPER_ADMIN'));
    assert.ok(json.data.user.permissions.includes('dashboard.read'));
    assert.ok(json.data.user.permissions.includes('reports.read'));
  });

  after(async () => {
    if (!session) return;
    const result = await request('/api/v1/auth/logout', {
      method: 'POST', headers: { Cookie: `${session.refreshCookie}; ${session.csrfCookie}`, 'X-CSRF-Token': session.csrfToken },
      body: '{}',
    });
    assert.equal(result.response.status, 204, 'QA login session should be revoked');
  });

  it('reads dashboard summary and time series', async () => {
    const summary = await request('/api/v1/dashboard/summary');
    assert.equal(summary.response.status, 200, `Dashboard summary returned ${summary.response.status} (${summary.json?.error?.code ?? ''})`);
    assert.equal(typeof summary.json?.data?.totals?.onHand, 'string');
    assert.ok(Array.isArray(summary.json?.data?.warehouses));
    const series = await request('/api/v1/dashboard/series?groupBy=day');
    assert.equal(series.response.status, 200, `Dashboard series returned ${series.response.status} (${series.json?.error?.code ?? ''})`);
    assert.ok(Array.isArray(series.json?.data));
  });

  it('reads every documented report without changing data', async () => {
    const reports = ['stock-balance', 'stock-movement', 'stock-in', 'stock-out', 'stock-transfer', 'stock-adjustment', 'low-stock', 'out-of-stock', 'inventory-valuation', 'inventory-aging', 'expired-products', 'serials', 'suppliers'];
    const failures: string[] = [];
    for (const name of reports) {
      const result = await request(`/api/v1/reports/${name}?page=1&pageSize=5`);
      if (result.response.status !== 200) failures.push(`${name}: ${result.response.status} ${result.json?.error?.code ?? ''}`);
      else if (!Array.isArray(result.json?.data) || result.json?.meta?.page !== 1 || result.json?.meta?.pageSize !== 5) failures.push(`${name}: response did not match paginated data envelope`);
    }
    assert.deepEqual(failures, [], failures.join('; '));
  });

  it('reads notifications only and leaves their state untouched', async () => {
    const result = await request('/api/v1/notifications?page=1&pageSize=5');
    assert.equal(result.response.status, 200, `Notification read returned ${result.response.status} (${result.json?.error?.code ?? ''})`);
    assert.ok(Array.isArray(result.json?.data));
    assert.equal(result.json?.meta?.pageSize, 5);
  });
});
