import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, resetAll, loggedIn, prepareCheckout, ACCOUNTS } from './helpers.js';

let srv;
let tc;
before(async () => { srv = await startServer(); tc = client(srv.base); });
after(async () => { await srv.close(); });
beforeEach(async () => { await resetAll(srv.base); });

test('[6장] TEST_MODE가 아니면 /test/* 가 없다', async () => {
  const off = await startServer({ testMode: false });
  try {
    const c = client(off.base);
    for (const p of ['/test/reset', '/test/stock', '/test/points', '/test/coupons', '/test/clock', '/test/price']) {
      assert.equal((await c.post(p, {})).status, 404, p);
    }
  } finally {
    await off.close();
  }
});

test('[6장] 초기 계정 3개: 일반·포인트 많음·신규', async () => {
  const n = (await (await loggedIn(srv.base, ACCOUNTS.normal)).get('/api/me')).data;
  assert.equal(n.points, 5000);
  assert.deepEqual(n.coupons.map((k) => [k.type, k.expiresOn, k.statusLabel]), [['fixed', '2027-12-31', '사용 가능'], ['rate', '2027-12-31', '사용 가능']]);
  const r = (await (await loggedIn(srv.base, ACCOUNTS.rich)).get('/api/me')).data;
  assert.deepEqual([r.points, r.coupons.length], [50000, 0]);
  const f = (await (await loggedIn(srv.base, ACCOUNTS.fresh)).get('/api/me')).data;
  assert.deepEqual([f.points, f.coupons.length], [0, 0]);
});

test('[6장] /test/reset 은 데이터와 시계를 초기 상태로 되돌린다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  await c.post('/api/orders', { token: (await prepareCheckout(c, [[1, 2]])).token, couponId: 1 });
  await c.post('/api/cart', { productId: 3, qty: 1 });
  await tc.post('/test/points', { email: ACCOUNTS.rich.email, points: 1 });
  const r = await tc.post('/test/reset');
  assert.equal(r.status, 200);
  const clock = (await tc.post('/test/clock', { now: null })).data;
  assert.equal(clock.fixed, false);
  assert.equal((await c.get('/api/orders')).data.orders.length, 0);
  assert.equal((await c.get('/api/cart')).data.items.length, 0, '세션은 유지되고 장바구니는 비워진다');
  assert.equal((await c.get('/api/me')).data.coupons.length, 2);
  assert.equal((await tc.get('/api/products/1')).data.stock, 50);
});

test('[6장] /test/stock, /test/points 와 입력 검증', async () => {
  let r = await tc.post('/test/stock', { productId: 5, stock: 0 });
  assert.equal(r.status, 200);
  assert.equal(r.data.product.soldOut, true);
  assert.equal((await tc.post('/test/stock', { productId: 5, stock: -1 })).status, 400);
  assert.equal((await tc.post('/test/stock', { productId: 999, stock: 1 })).status, 404);
  r = await tc.post('/test/points', { email: ACCOUNTS.fresh.email, points: 12345 });
  assert.deepEqual([r.status, r.data.points], [200, 12345]);
  assert.equal((await tc.post('/test/points', { email: 'x@y.z', points: 1 })).status, 404);
  assert.equal((await tc.post('/test/points', { email: ACCOUNTS.fresh.email, points: '1' })).status, 400);
});

test('[6장] /test/price 는 상품 가격을 바꾸고 입력을 검증한다', async () => {
  let r = await tc.post('/test/price', { productId: 15, price: 1 });
  assert.equal(r.status, 200);
  assert.deepEqual([r.data.product.id, r.data.product.price], [15, 1]);
  assert.equal((await tc.get('/api/products/15')).data.price, 1);
  r = await tc.post('/test/price', { productId: 11, price: 1000000 });
  assert.deepEqual([r.status, r.data.product.price], [200, 1000000]);
  for (const price of [0, 1000001, -1, 1.5, '1000', null]) {
    assert.equal((await tc.post('/test/price', { productId: 1, price })).status, 400, String(price));
  }
  assert.equal((await tc.post('/test/price', { productId: 1 })).status, 400);
  assert.equal((await tc.post('/test/price', { productId: '1', price: 100 })).status, 400);
  assert.equal((await tc.post('/test/price', { productId: 999, price: 100 })).status, 404);
  assert.equal((await tc.get('/api/products/1')).data.price, 12000, '실패한 요청은 가격을 바꾸지 않는다');
});

test('[6장] /test/price 는 장바구니에 바로 반영되고 기존 주문 금액은 그대로이며 reset 으로 돌아간다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const { token } = await prepareCheckout(c, [[1, 2]]);
  const order = (await c.post('/api/orders', { token })).data.order;
  assert.deepEqual([order.items[0].price, order.subtotal], [12000, 24000]);

  await c.post('/api/cart', { productId: 1, qty: 3 });
  await tc.post('/test/price', { productId: 1, price: 12345 });
  const cart = (await c.get('/api/cart')).data;
  assert.deepEqual([cart.items[0].price, cart.items[0].lineTotal, cart.subtotal], [12345, 37035, 37035]);

  const detail = (await c.get(`/api/orders/${order.orderNo}`)).data;
  assert.deepEqual([detail.items[0].price, detail.items[0].lineTotal, detail.subtotal, detail.total], [12000, 24000, 24000, order.total]);
  assert.equal((await c.get('/api/orders')).data.orders[0].total, order.total);

  await tc.post('/test/reset');
  assert.equal((await tc.get('/api/products/1')).data.price, 12000);
});

test('[6장] /test/coupons 는 종류와 만료일을 지정해 지급한다', async () => {
  const r = await tc.post('/test/coupons', { email: ACCOUNTS.fresh.email, type: 'rate', expiresOn: '2026-12-31' });
  assert.equal(r.status, 200);
  assert.equal(r.data.coupon.type, 'rate');
  const f = (await (await loggedIn(srv.base, ACCOUNTS.fresh)).get('/api/me')).data;
  assert.deepEqual(f.coupons.map((k) => [k.id, k.expiresOn]), [[r.data.coupon.id, '2026-12-31']]);
  assert.equal((await tc.post('/test/coupons', { email: ACCOUNTS.fresh.email, type: 'gift', expiresOn: '2026-12-31' })).status, 400);
  assert.equal((await tc.post('/test/coupons', { email: ACCOUNTS.fresh.email, type: 'fixed', expiresOn: '2026/12/31' })).status, 400);
});

test('[6장][B-13] /test/clock 은 시각을 고정하고 null로 해제한다', async () => {
  let r = await tc.post('/test/clock', { now: '2027-03-01T08:30:00+09:00' });
  assert.deepEqual([r.data.fixed, r.data.nowKst], [true, '2027-03-01 08:30:00']);
  await new Promise((res) => setTimeout(res, 20));
  r = await tc.post('/test/clock', { now: '2027-03-01T08:30:00+09:00' });
  assert.equal(r.data.nowKst, '2027-03-01 08:30:00');
  assert.equal((await tc.post('/test/clock', { now: '2027-03-01T08:30:00' })).status, 400);
  assert.equal((await tc.post('/test/clock', {})).status, 400);
  r = await tc.post('/test/clock', { now: null });
  assert.equal(r.data.fixed, false);
  assert.ok(Math.abs(Date.parse(r.data.now) - Date.now()) < 5000);
});
