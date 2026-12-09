import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, resetAll, loggedIn, ACCOUNTS } from './helpers.js';

let srv;
let tc; // 테스트 지원 API 호출용
before(async () => { srv = await startServer(); tc = client(srv.base); });
after(async () => { await srv.close(); });
beforeEach(async () => { await resetAll(srv.base); });

test('[SPEC-CART-01] 수량 상한은 min(10, 재고)', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  assert.equal((await c.post('/api/cart', { productId: 1, qty: 10 })).status, 200);
  const over = await c.post('/api/cart', { productId: 6, qty: 11 });
  assert.equal(over.status, 409);
  assert.equal(over.data.error, '담을 수 있는 수량을 넘었습니다 (최대 10개)');
  const one = await c.post('/api/cart', { productId: 8, qty: 2 });
  assert.equal(one.data.error, '담을 수 있는 수량을 넘었습니다 (최대 1개)');
  assert.equal((await c.post('/api/cart', { productId: 8, qty: 1 })).status, 200);
  assert.equal((await c.post('/api/cart', { productId: 2, qty: 0 })).status, 400);
});

test('[SPEC-CART-02][B-03] 같은 상품은 수량이 더해지고, 상한을 넘으면 담지 않는다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  await c.post('/api/cart', { productId: 1, qty: 4 });
  const r = await c.post('/api/cart', { productId: 1, qty: 3 });
  assert.deepEqual(r.data.items.map((i) => [i.productId, i.qty]), [[1, 7]]);
  const over = await c.post('/api/cart', { productId: 1, qty: 4 });
  assert.equal(over.status, 409);
  assert.equal(over.data.error, '담을 수 있는 수량을 넘었습니다 (최대 10개)');
  assert.equal((await c.get('/api/cart')).data.items[0].qty, 7);
  await tc.post('/test/stock', { productId: 3, stock: 5 });
  await c.post('/api/cart', { productId: 3, qty: 3 });
  const over2 = await c.post('/api/cart', { productId: 3, qty: 3 });
  assert.equal(over2.data.error, '담을 수 있는 수량을 넘었습니다 (최대 5개)');
});

test('[SPEC-CART-03] 상품 종류는 최대 10개', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const ids = [1, 2, 3, 5, 6, 7, 8, 9, 10, 11];
  for (const id of ids) assert.equal((await c.post('/api/cart', { productId: id, qty: 1 })).status, 200);
  const r = await c.post('/api/cart', { productId: 12, qty: 1 });
  assert.equal(r.status, 409);
  assert.equal(r.data.error, '장바구니에는 최대 10종류까지 담을 수 있습니다');
  assert.equal((await c.post('/api/cart', { productId: 1, qty: 1 })).status, 200, '이미 담긴 상품은 종류가 늘지 않는다');
});

test('[SPEC-CART-04] 수량 변경·삭제 시 합계가 다시 계산되고, 0으로 만들 수 없다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  await c.post('/api/cart', { productId: 1, qty: 1 });
  await c.post('/api/cart', { productId: 6, qty: 2 });
  let r = await c.patch('/api/cart/1', { qty: 3 });
  assert.equal(r.data.subtotal, 12000 * 3 + 5000 * 2);
  const zero = await c.patch('/api/cart/1', { qty: 0 });
  assert.equal(zero.status, 400);
  assert.equal((await c.patch('/api/cart/1', { qty: 11 })).status, 409);
  r = await c.del('/api/cart/6');
  assert.equal(r.data.subtotal, 36000);
  assert.deepEqual(r.data.items.map((i) => i.productId), [1]);
});

test('[SPEC-CART-05] 상품 합계 = Σ(가격×수량), 무료 배송 안내 문구', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  await c.post('/api/cart', { productId: 15, qty: 3 });
  await c.post('/api/cart', { productId: 2, qty: 2 });
  const r = await c.get('/api/cart');
  assert.equal(r.data.subtotal, 1000 * 3 + 45000 * 2);
  assert.deepEqual(r.data.items.map((i) => i.lineTotal), [3000, 90000]);
  assert.equal(r.data.freeShippingNotice, '40,000원 이상 구매 시 무료 배송');
});

test('[SPEC-CART-06][B-14] 재고가 줄면 "재고 부족", 주문서로 못 넘어감, 수량을 줄여 해소', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  await c.post('/api/cart', { productId: 1, qty: 5 });
  await tc.post('/test/stock', { productId: 1, stock: 3 });
  let cart = (await c.get('/api/cart')).data;
  assert.equal(cart.items[0].shortage, true);
  assert.equal(cart.canCheckout, false);
  const co = await c.post('/api/checkout');
  assert.equal(co.status, 409);
  assert.equal((await c.patch('/api/cart/1', { qty: 4 })).status, 409);
  cart = (await c.patch('/api/cart/1', { qty: 3 })).data;
  assert.equal(cart.items[0].shortage, false);
  assert.equal((await c.post('/api/checkout')).status, 200);
});

test('[SPEC-CART-06][B-14] 품절되면 삭제만 가능, 재고 부족 상품도 10종류에 포함', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const ids = [1, 2, 3, 5, 6, 7, 8, 9, 10, 11];
  for (const id of ids) await c.post('/api/cart', { productId: id, qty: 1 });
  await tc.post('/test/stock', { productId: 2, stock: 0 });
  const cart = (await c.get('/api/cart')).data;
  const p2 = cart.items.find((i) => i.productId === 2);
  assert.equal(p2.shortage, true);
  assert.equal(p2.soldOut, true);
  assert.equal((await c.patch('/api/cart/2', { qty: 1 })).status, 409);
  assert.equal((await c.post('/api/cart', { productId: 12, qty: 1 })).status, 409);
  assert.equal((await c.del('/api/cart/2')).status, 200);
  assert.equal((await c.post('/api/cart', { productId: 12, qty: 1 })).status, 200);
});
