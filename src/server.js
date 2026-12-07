import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as clock from './clock.js';
import * as shop from './shop.js';
import { COUPON_TYPES } from './seed.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};

const SESSION_COOKIE = 'sid';

function send(res, status, body, headers = {}) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(data);
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new shop.ShopError(413, '요청이 너무 큽니다', 'BODY_TOO_LARGE');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' ? v : {};
  } catch {
    throw new shop.ShopError(400, '요청 본문이 올바른 JSON이 아닙니다', 'INVALID_JSON');
  }
}

function badRequest(message) {
  return new shop.ShopError(400, message, 'INVALID_REQUEST');
}

function isNonNegInt(v) {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

export function createServer({ testMode = false } = {}) {
  const sessions = new Map(); // token -> userId

  function currentUserId(req) {
    const sid = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    const userId = sid ? sessions.get(sid) : undefined;
    return userId !== undefined && shop.userExists(userId) ? userId : null;
  }

  function requireUser(req) {
    const userId = currentUserId(req);
    if (userId === null) throw new shop.ShopError(401, '로그인이 필요합니다', 'LOGIN_REQUIRED');
    return userId;
  }

  async function handleApi(req, res, url) {
    const method = req.method;
    const p = url.pathname;
    let m;

    if (method === 'GET' && p === '/api/session') {
      const userId = currentUserId(req);
      const me = userId === null ? null : shop.getMe(userId);
      return send(res, 200, { loggedIn: userId !== null, email: me ? me.email : null, name: me ? me.name : null });
    }
    if (method === 'POST' && p === '/api/login') {
      const body = await readJson(req);
      const userId = shop.login(body.email, body.password);
      const sid = randomUUID();
      sessions.set(sid, userId);
      const me = shop.getMe(userId);
      return send(res, 200, { loggedIn: true, email: me.email, name: me.name }, {
        'Set-Cookie': `${SESSION_COOKIE}=${sid}; Path=/; HttpOnly; SameSite=Lax`,
      });
    }
    if (method === 'POST' && p === '/api/logout') {
      const sid = parseCookies(req.headers.cookie)[SESSION_COOKIE];
      if (sid) sessions.delete(sid);
      return send(res, 200, { loggedIn: false }, { 'Set-Cookie': `${SESSION_COOKIE}=; Path=/; HttpOnly; Max-Age=0` });
    }

    if (method === 'GET' && p === '/api/products') {
      const q = url.searchParams;
      return send(res, 200, shop.listProducts({ category: q.get('category') || '', q: q.get('q') ?? '', sort: q.get('sort') || '' }));
    }
    if (method === 'GET' && (m = p.match(/^\/api\/products\/(\d+)$/))) {
      return send(res, 200, shop.getProductDetail(Number(m[1])));
    }

    if (method === 'GET' && p === '/api/cart') return send(res, 200, shop.getCart(requireUser(req)));
    if (method === 'POST' && p === '/api/cart') {
      const userId = requireUser(req);
      const body = await readJson(req);
      return send(res, 200, shop.addToCart(userId, Number(body.productId), body.qty ?? 1));
    }
    if ((m = p.match(/^\/api\/cart\/(\d+)$/))) {
      const userId = requireUser(req);
      if (method === 'PATCH') {
        const body = await readJson(req);
        return send(res, 200, shop.updateCartQty(userId, Number(m[1]), body.qty));
      }
      if (method === 'DELETE') return send(res, 200, shop.removeFromCart(userId, Number(m[1])));
    }

    if (method === 'POST' && p === '/api/checkout') return send(res, 200, shop.openCheckout(requireUser(req)));
    if (method === 'POST' && p === '/api/checkout/quote') {
      const userId = requireUser(req);
      const body = await readJson(req);
      return send(res, 200, shop.quote(userId, body.token, { couponId: body.couponId, points: body.points }));
    }

    if (method === 'POST' && p === '/api/orders') {
      const userId = requireUser(req);
      const body = await readJson(req);
      const result = shop.placeOrder(userId, { token: body.token, couponId: body.couponId, points: body.points });
      return send(res, result.duplicate ? 200 : 201, result);
    }
    if (method === 'GET' && p === '/api/orders') return send(res, 200, { orders: shop.listOrders(requireUser(req)) });
    if (method === 'GET' && (m = p.match(/^\/api\/orders\/(ORD-\d{8}-\d{4,})$/))) {
      return send(res, 200, shop.orderDetail(requireUser(req), m[1]));
    }
    if (method === 'POST' && (m = p.match(/^\/api\/orders\/(ORD-\d{8}-\d{4,})\/cancel$/))) {
      return send(res, 200, shop.cancelOrder(requireUser(req), m[1]));
    }

    if (method === 'GET' && p === '/api/me') return send(res, 200, shop.getMe(requireUser(req)));

    return send(res, 404, { error: '요청한 API가 없습니다', code: 'NOT_FOUND' });
  }

  async function handleTest(req, res, url) {
    const p = url.pathname;
    if (req.method !== 'POST') return send(res, 404, { error: '요청한 API가 없습니다', code: 'NOT_FOUND' });
    const body = await readJson(req);

    if (p === '/test/reset') {
      shop.reset();
      clock.setFixed(null);
      return send(res, 200, { ok: true });
    }
    if (p === '/test/stock') {
      if (!isNonNegInt(body.productId) || !isNonNegInt(body.stock)) throw badRequest('productId와 stock은 0 이상의 정수여야 합니다');
      return send(res, 200, { ok: true, product: shop.testSetStock(body.productId, body.stock) });
    }
    if (p === '/test/price') {
      if (!isNonNegInt(body.productId)) throw badRequest('productId는 0 이상의 정수여야 합니다');
      if (!Number.isInteger(body.price) || body.price < 1 || body.price > 1000000) throw badRequest('price는 1~1,000,000 사이의 정수여야 합니다');
      return send(res, 200, { ok: true, product: shop.testSetPrice(body.productId, body.price) });
    }
    if (p === '/test/points') {
      if (typeof body.email !== 'string' || !isNonNegInt(body.points)) throw badRequest('email은 문자열, points는 0 이상의 정수여야 합니다');
      return send(res, 200, { ok: true, ...shop.testSetPoints(body.email, body.points) });
    }
    if (p === '/test/coupons') {
      if (typeof body.email !== 'string') throw badRequest('email은 문자열이어야 합니다');
      if (!Object.hasOwn(COUPON_TYPES, body.type)) throw badRequest('type은 "fixed" 또는 "rate"여야 합니다');
      if (typeof body.expiresOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.expiresOn) || Number.isNaN(Date.parse(`${body.expiresOn}T00:00:00+09:00`))) {
        throw badRequest('expiresOn은 YYYY-MM-DD 형식이어야 합니다');
      }
      return send(res, 200, { ok: true, ...shop.testGrantCoupon(body.email, body.type, body.expiresOn) });
    }
    if (p === '/test/clock') {
      if (!Object.hasOwn(body, 'now')) throw badRequest('now 값이 필요합니다 (시각 문자열 또는 null)');
      if (body.now === null) {
        clock.setFixed(null);
      } else {
        if (typeof body.now !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(body.now) || Number.isNaN(Date.parse(body.now))) {
          throw badRequest('now는 시간대를 포함한 ISO 8601 형식이어야 합니다 (예: 2026-12-14T10:00:00+09:00)');
        }
        clock.setFixed(Date.parse(body.now));
      }
      shop.settleOrders();
      const n = clock.now();
      return send(res, 200, { ok: true, fixed: clock.isFixed(), now: new Date(n).toISOString(), nowKst: clock.kstDateTime(n) });
    }
    return send(res, 404, { error: '요청한 API가 없습니다', code: 'NOT_FOUND' });
  }

  async function handleStatic(req, res, url) {
    const entry = STATIC_FILES[url.pathname];
    if (req.method !== 'GET' || !entry) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
    const data = await readFile(path.join(PUBLIC_DIR, entry[0]));
    res.writeHead(200, { 'Content-Type': entry[1], 'Cache-Control': 'no-cache' });
    res.end(data);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      shop.settleOrders();
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      if (url.pathname === '/test' || url.pathname.startsWith('/test/')) {
        if (!testMode) return send(res, 404, { error: '요청한 API가 없습니다', code: 'NOT_FOUND' });
        return await handleTest(req, res, url);
      }
      return await handleStatic(req, res, url);
    } catch (err) {
      if (err instanceof shop.ShopError) return send(res, err.status, { error: err.message, code: err.code });
      console.error(err);
      return send(res, 500, { error: '서버 오류가 발생했습니다', code: 'INTERNAL' });
    }
  });
  return server;
}
