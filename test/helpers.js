import { createServer } from '../src/server.js';

export const ACCOUNTS = {
  normal: { email: 'normal@minishop.test', password: 'normal1234' },
  rich: { email: 'rich@minishop.test', password: 'rich1234' },
  fresh: { email: 'new@minishop.test', password: 'new1234' },
};

export const BASE_TIME = '2026-12-07T10:00:00+09:00';

export async function startServer({ testMode = true } = {}) {
  const server = createServer({ testMode });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((r) => server.close(r)) };
}

export function client(base) {
  let cookie = '';
  async function req(method, path, body) {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const v = setCookie.split(';')[0];
      cookie = v.endsWith('=') ? '' : v;
    }
    const text = await res.text();
    let data = text;
    try { data = JSON.parse(text); } catch { /* 텍스트 응답 */ }
    return { status: res.status, data, headers: res.headers };
  }
  return {
    req,
    get: (p) => req('GET', p),
    post: (p, b) => req('POST', p, b ?? {}),
    patch: (p, b) => req('PATCH', p, b),
    del: (p) => req('DELETE', p),
    login: (acc) => req('POST', '/api/login', acc),
  };
}

export async function resetAll(base, now = BASE_TIME) {
  const c = client(base);
  await c.post('/test/reset');
  if (now) await c.post('/test/clock', { now });
}

export async function loggedIn(base, acc) {
  const c = client(base);
  const r = await c.login(acc);
  if (r.status !== 200) throw new Error(`login failed: ${JSON.stringify(r.data)}`);
  return c;
}

// 장바구니에 담고 주문서를 연다. items: [[productId, qty], ...]
export async function prepareCheckout(c, items) {
  for (const [productId, qty] of items) {
    const r = await c.post('/api/cart', { productId, qty });
    if (r.status !== 200) throw new Error(`add failed: ${JSON.stringify(r.data)}`);
  }
  const co = await c.post('/api/checkout');
  if (co.status !== 200) throw new Error(`checkout failed: ${JSON.stringify(co.data)}`);
  return co.data;
}
