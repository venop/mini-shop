import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, resetAll, loggedIn, prepareCheckout, ACCOUNTS } from './helpers.js';

let srv;
let tc;
before(async () => { srv = await startServer(); tc = client(srv.base); });
after(async () => { await srv.close(); });
beforeEach(async () => { await resetAll(srv.base); });

const FIXED = 1; // 일반 계정의 정액 쿠폰 id
const RATE = 2; // 일반 계정의 정률 쿠폰 id

const quote = (c, token, body) => c.post('/api/checkout/quote', { token, ...body });

// ───────── SPEC-CPN ─────────

test('[SPEC-CPN-01] 최소 주문 금액은 상품 합계 기준, 같으면 사용 가능', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  // 20,000원 = 수건 1,000 × 2 + 토트백 18,000
  const co = await prepareCheckout(c, [[15, 2], [7, 1]]);
  assert.equal(co.subtotal, 20000);
  const fixed = co.coupons.find((x) => x.id === FIXED);
  const rate = co.coupons.find((x) => x.id === RATE);
  assert.equal(fixed.usable, true);
  assert.equal(rate.usable, false);
  assert.equal(rate.reason, '최소 주문 금액 미달');
  const q = (await quote(c, co.token, { couponId: FIXED })).data;
  assert.equal(q.couponDiscount, 3000);
  assert.equal(q.shippingFee, 3000);
  assert.equal(q.total, 20000 - 3000 + 3000);
});

test('[SPEC-CPN-01] 19,999원 이하면 정액 쿠폰 미달 (배송비는 기준에 포함하지 않음)', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const co = await prepareCheckout(c, [[15, 1], [7, 1]]); // 19,000
  assert.equal(co.coupons.find((x) => x.id === FIXED).usable, false);
  const q = (await quote(c, co.token, { couponId: FIXED })).data;
  assert.equal(q.couponError, '최소 주문 금액 미달');
  assert.equal(q.canOrder, false);
});

test('[SPEC-CPN-02] 정률 10% 버림, 최대 5,000원', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  // 30,000원: 3,000원
  let co = await prepareCheckout(c, [[3, 1], [15, 1]]);
  assert.equal((await quote(c, co.token, { couponId: RATE })).data.couponDiscount, 3000);
  await c.del('/api/cart/3'); await c.del('/api/cart/15');
  co = await prepareCheckout(c, [[2, 2]]); // 90,000 → 9,000 → 5,000
  const q = (await quote(c, co.token, { couponId: RATE })).data;
  assert.equal(q.couponDiscount, 5000);
  const { evaluateCoupon } = await import('../src/shop.js');
  const c1 = { type: 'rate', expiresOn: '2099-12-31' };
  assert.equal(evaluateCoupon(c1, 30009, Date.parse('2026-12-07T00:00:00+09:00')).discount, 3000);
  assert.equal(evaluateCoupon(c1, 49999, Date.parse('2026-12-07T00:00:00+09:00')).discount, 4999);
  assert.equal(evaluateCoupon(c1, 50000, Date.parse('2026-12-07T00:00:00+09:00')).discount, 5000);
});

test('[SPEC-CPN-03] 쿠폰 1장만, 못 쓰는 쿠폰은 이유와 함께 표시', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  await tc.post('/test/coupons', { email: ACCOUNTS.normal.email, type: 'fixed', expiresOn: '2026-12-01' });
  const co = await prepareCheckout(c, [[2, 1]]); // 45,000
  assert.equal(co.coupons.length, 3);
  const expired = co.coupons.find((x) => x.expiresOn === '2026-12-01');
  assert.equal(expired.usable, false);
  assert.equal(expired.reason, '기간 만료');
  assert.equal(typeof co.selectedCouponId, 'object'); // null
  const q = (await quote(c, co.token, { couponId: RATE })).data;
  assert.equal(q.selectedCouponId, RATE);
  assert.equal(q.couponDiscount, 4500);
});

test('[SPEC-CPN-03][B-07] 만료와 금액 미달이 겹치면 "기간 만료"', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  await tc.post('/test/coupons', { email: ACCOUNTS.normal.email, type: 'rate', expiresOn: '2026-12-06' });
  const co = await prepareCheckout(c, [[15, 1]]);
  const x = co.coupons.find((k) => k.expiresOn === '2026-12-06');
  assert.equal(x.reason, '기간 만료');
});

test('[SPEC-CPN-04][B-01] 만료일 23:59:59(KST)까지 사용 가능, 다음 날 0시부터 만료', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  await tc.post('/test/coupons', { email: ACCOUNTS.normal.email, type: 'fixed', expiresOn: '2026-12-10' });
  await tc.post('/test/clock', { now: '2026-12-10T23:59:59+09:00' });
  let co = await prepareCheckout(c, [[2, 1]]);
  assert.equal(co.coupons.find((k) => k.expiresOn === '2026-12-10').usable, true);
  await tc.post('/test/clock', { now: '2026-12-11T00:00:00+09:00' });
  co = (await c.post('/api/checkout')).data;
  const x = co.coupons.find((k) => k.expiresOn === '2026-12-10');
  assert.equal(x.usable, false);
  assert.equal(x.reason, '기간 만료');
  const me = (await c.get('/api/me')).data;
  assert.equal(me.coupons.find((k) => k.expiresOn === '2026-12-10').statusLabel, '기간 만료');
});

test('[SPEC-CPN-05] 쓴 쿠폰은 보유 목록에서 사라지고 취소하면 돌아온다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const co = await prepareCheckout(c, [[2, 1]]);
  const o = (await c.post('/api/orders', { token: co.token, couponId: FIXED })).data.order;
  let me = (await c.get('/api/me')).data;
  assert.deepEqual(me.coupons.map((k) => k.id), [RATE]);
  await c.post(`/api/orders/${o.orderNo}/cancel`);
  me = (await c.get('/api/me')).data;
  assert.deepEqual(me.coupons.map((k) => k.id).sort(), [FIXED, RATE]);
  assert.equal(me.coupons.find((k) => k.id === FIXED).statusLabel, '사용 가능');
});

test('[SPEC-CPN-05] 만료일이 지난 쿠폰은 돌아오되 "기간 만료"로 표시되고 쓸 수 없다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const g = (await tc.post('/test/coupons', { email: ACCOUNTS.normal.email, type: 'fixed', expiresOn: '2026-12-08' })).data;
  const co = await prepareCheckout(c, [[2, 1]]);
  const o = (await c.post('/api/orders', { token: co.token, couponId: g.coupon.id })).data.order;
  await tc.post('/test/clock', { now: '2026-12-09T09:00:00+09:00' });
  const detail = (await c.get(`/api/orders/${o.orderNo}`)).data;
  assert.equal(detail.cancelPreview.coupon.expired, true);
  await c.post(`/api/orders/${o.orderNo}/cancel`);
  const me = (await c.get('/api/me')).data;
  const back = me.coupons.find((k) => k.id === g.coupon.id);
  assert.equal(back.statusLabel, '기간 만료');
  const co2 = await prepareCheckout(c, [[2, 1]]);
  assert.equal(co2.coupons.find((k) => k.id === g.coupon.id).usable, false);
  const r = await c.post('/api/orders', { token: co2.token, couponId: g.coupon.id });
  assert.equal(r.data.error, '쿠폰을 사용할 수 없습니다 (기간 만료)');
});

// ───────── SPEC-PNT ─────────

test('[SPEC-PNT-01] 1,000P 이상 1P 단위, 보유 포인트 초과 불가', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal); // 5,000P
  const co = await prepareCheckout(c, [[2, 1]]); // 45,000 → 한도 22,500
  assert.equal((await quote(c, co.token, { points: 999 })).data.pointsError, '최소 1,000P');
  let q = (await quote(c, co.token, { points: 1000 })).data;
  assert.equal(q.pointsError, null);
  assert.equal(q.pointsUsed, 1000);
  q = (await quote(c, co.token, { points: '1001' })).data;
  assert.equal(q.pointsUsed, 1001);
  assert.equal((await quote(c, co.token, { points: 5000 })).data.pointsUsed, 5000);
  assert.equal((await quote(c, co.token, { points: 5001 })).data.pointsError, '보유 포인트 초과');
});

test('[SPEC-PNT-02] 사용 한도는 상품 합계의 50%(버림)', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.rich); // 50,000P
  const co = await prepareCheckout(c, [[1, 1], [15, 1]]); // 13,000 → 6,500
  assert.equal(co.pointLimit, 6500);
  assert.equal((await quote(c, co.token, { points: 6500 })).data.pointsUsed, 6500);
  assert.equal((await quote(c, co.token, { points: 6501 })).data.pointsError, '사용 한도 초과');
  const { pointLimit } = await import('../src/shop.js');
  assert.equal(pointLimit(13001), 6500);
});

test('[SPEC-PNT-03] 전액 사용 = min(보유, 한도)', async () => {
  const rich = await loggedIn(srv.base, ACCOUNTS.rich);
  const co1 = await prepareCheckout(rich, [[2, 1]]); // 한도 22,500, 보유 50,000
  assert.equal(co1.maxUsablePoints, 22500);
  const normal = await loggedIn(srv.base, ACCOUNTS.normal);
  const co2 = await prepareCheckout(normal, [[2, 1]]); // 한도 22,500, 보유 5,000
  assert.equal(co2.maxUsablePoints, 5000);
});

test('[SPEC-PNT-04][B-05] 범위를 벗어나면 이유 표시·주문 불가, 우선순위와 특수 입력', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal); // 5,000P
  const co = await prepareCheckout(c, [[1, 1]]); // 12,000 → 한도 6,000
  await tc.post('/test/points', { email: ACCOUNTS.normal.email, points: 3000 });
  const cases = [
    [500, '최소 1,000P'],
    ['1500.5', '최소 1,000P'],
    [1500.5, '최소 1,000P'],
    ['-2000', '최소 1,000P'],
    ['abc', '최소 1,000P'],
    [4000, '보유 포인트 초과'],
    [7000, '보유 포인트 초과'], // 보유와 한도를 모두 넘으면 보유 포인트 초과
  ];
  for (const [input, expected] of cases) {
    const q = (await quote(c, co.token, { points: input })).data;
    assert.equal(q.pointsError, expected, String(input));
    assert.equal(q.canOrder, false);
  }
  await tc.post('/test/points', { email: ACCOUNTS.normal.email, points: 50000 });
  assert.equal((await quote(c, co.token, { points: 6001 })).data.pointsError, '사용 한도 초과');
  for (const blank of ['', '  ', 0, '0', null]) {
    const q = (await quote(c, co.token, { points: blank })).data;
    assert.equal(q.pointsError, null, JSON.stringify(blank));
    assert.equal(q.pointsUsed, 0);
    assert.equal(q.canOrder, true);
  }
  const r = await c.post('/api/orders', { token: co.token, points: 500 });
  assert.equal(r.status, 400);
  assert.equal(r.data.error, '포인트를 사용할 수 없습니다 (최소 1,000P)');
});

test('[SPEC-PNT-05] 적립 예정 = (상품 합계 − 쿠폰 − 포인트) × 1% 버림, 배송비 제외', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const co = await prepareCheckout(c, [[1, 1], [15, 1]]); // 13,000, 배송비 3,000
  assert.equal(co.earnPoints, 130);
  const q = (await quote(c, co.token, { points: 1999 })).data;
  assert.equal(q.earnPoints, Math.floor((13000 - 1999) / 100));
  const q2 = (await quote(c, co.token, { couponId: null, points: '' })).data;
  assert.equal(q2.total, 16000);
  assert.equal(q2.earnPoints, 130);
  const r = (await c.post('/api/orders', { token: co.token, points: 1999 })).data.order;
  assert.equal(r.earnPoints, 110);
  assert.equal((await c.get('/api/me')).data.points, 5000 - 1999, '주문 때는 적립되지 않는다');
});

// ───────── v2: 쿠폰·포인트 함께 사용 ─────────

test('[v2 4장] 쿠폰과 포인트를 함께 쓸 수 있고 쿠폰이 먼저 적용된다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal); // 5,000P
  const co = await prepareCheckout(c, [[2, 1]]); // 45,000
  const q = (await quote(c, co.token, { couponId: FIXED, points: 1000 })).data;
  assert.equal(q.error, undefined);
  assert.deepEqual([q.couponDiscount, q.pointsUsed, q.shippingFee, q.total, q.canOrder], [3000, 1000, 0, 41000, true]);
  assert.equal(q.pointLimit, 21000);
  const r = await c.post('/api/orders', { token: co.token, couponId: FIXED, points: 1000 });
  assert.equal(r.status, 201);
  assert.deepEqual([r.data.order.couponDiscount, r.data.order.pointsUsed, r.data.order.total], [3000, 1000, 41000]);
  const me = (await c.get('/api/me')).data;
  assert.equal(me.points, 4000);
  assert.ok(!me.coupons.some((k) => k.id === FIXED));
});

test('[v2 SPEC-PNT-02·03] 한도는 쿠폰 할인 후 금액의 50%, 쿠폰이 없으면 v1.1과 같다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  await tc.post('/test/points', { email: ACCOUNTS.normal.email, points: 50000 });
  const co = await prepareCheckout(c, [[2, 1]]); // 45,000
  assert.equal(co.pointLimit, 22500);
  let q = (await quote(c, co.token, { couponId: RATE })).data; // 4,500 할인 → 40,500 → 20,250
  assert.equal(q.pointLimit, 20250);
  assert.equal(q.maxUsablePoints, 20250);
  assert.equal((await quote(c, co.token, { couponId: RATE, points: 20250 })).data.pointsError, null);
  q = (await quote(c, co.token, { couponId: RATE, points: 20251 })).data;
  assert.equal(q.pointsError, '사용 한도 초과');
  assert.equal(q.canOrder, false);
});

test('[v2 쿠폰 변경] 포인트를 입력한 뒤 쿠폰을 고르면 한도를 다시 계산하고 입력은 그대로 둔다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  await tc.post('/test/points', { email: ACCOUNTS.normal.email, points: 50000 });
  const co = await prepareCheckout(c, [[7, 1], [15, 2]]); // 20,000
  let q = (await quote(c, co.token, { points: 10000 })).data;
  assert.deepEqual([q.pointLimit, q.pointsUsed, q.pointsError], [10000, 10000, null]);
  q = (await quote(c, co.token, { couponId: FIXED, points: 10000 })).data;
  assert.deepEqual([q.couponDiscount, q.pointLimit, q.pointsError, q.canOrder], [3000, 8500, '사용 한도 초과', false]);
  const r = await c.post('/api/orders', { token: co.token, couponId: FIXED, points: 10000 });
  assert.equal(r.status, 400);
  assert.equal(r.data.error, '포인트를 사용할 수 없습니다 (사용 한도 초과)');
});

test('[v2 B-08] 쿠폰이 실패하면 포인트는 확인하지 않고 쿠폰 오류만 표시한다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal); // 5,000P
  const co = await prepareCheckout(c, [[2, 1]]);
  const r = await c.post('/api/orders', { token: co.token, couponId: 999, points: 9999 });
  assert.equal(r.status, 400);
  assert.equal(r.data.error, '쿠폰을 사용할 수 없습니다 (보유하지 않은 쿠폰)');
});

test('[v2 SPEC-PNT-05] 적립 예정은 쿠폰과 포인트를 함께 뺀 금액의 1%', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const co = await prepareCheckout(c, [[2, 1]]); // 45,000
  const q = (await quote(c, co.token, { couponId: FIXED, points: 1234 })).data;
  assert.equal(q.earnPoints, Math.floor((45000 - 3000 - 1234) / 100));
});

// ───────── v2 3장 계산 예시 ─────────

test('[v2 3장] 계산 예시 1~5', async () => {
  const rich = await loggedIn(srv.base, ACCOUNTS.rich); // 50,000P
  const grant = async (type) => (await tc.post('/test/coupons', { email: ACCOUNTS.rich.email, type, expiresOn: '2027-12-31' })).data.coupon.id;
  const row = (q) => [q.couponDiscount, q.pointLimit, q.pointsUsed, q.shippingFee, q.total, q.earnPoints];
  const clearCart = async () => { for (const i of (await rich.get('/api/cart')).data.items) await rich.del(`/api/cart/${i.productId}`); };

  // 1) 합계 40,000 + 정액 쿠폰 + 포인트 전액
  let cid = await grant('fixed');
  let co = await prepareCheckout(rich, [[5, 1], [15, 1]]);
  assert.equal(co.subtotal, 40000);
  let q = (await quote(rich, co.token, { couponId: cid })).data;
  q = (await quote(rich, co.token, { couponId: cid, points: q.maxUsablePoints })).data;
  assert.deepEqual(row(q), [3000, 18500, 18500, 0, 18500, 185]);

  // 2) 합계 39,999 + 정률 쿠폰 + 포인트 전액
  await clearCart();
  await tc.post('/test/price', { productId: 5, price: 38999 });
  cid = await grant('rate');
  co = await prepareCheckout(rich, [[5, 1], [15, 1]]);
  assert.equal(co.subtotal, 39999);
  q = (await quote(rich, co.token, { couponId: cid })).data;
  q = (await quote(rich, co.token, { couponId: cid, points: q.maxUsablePoints })).data;
  assert.deepEqual(row(q), [3999, 18000, 18000, 3000, 21000, 180]);

  // 3) 합계 35,000 + 포인트 1,000
  await clearCart();
  co = await prepareCheckout(rich, [[17, 1]]);
  q = (await quote(rich, co.token, { points: 1000 })).data;
  assert.deepEqual(row(q), [0, 17500, 1000, 3000, 37000, 340]);

  // 4) 합계 60,000 + 정률 쿠폰(최대 할인) + 포인트 전액
  await clearCart();
  co = await prepareCheckout(rich, [[1, 5]]);
  q = (await quote(rich, co.token, { couponId: cid })).data;
  q = (await quote(rich, co.token, { couponId: cid, points: q.maxUsablePoints })).data;
  assert.deepEqual(row(q), [5000, 27500, 27500, 0, 27500, 275]);

  // 5) 합계 20,000, 포인트 10,000 입력 후 정액 쿠폰 선택
  await clearCart();
  const fid = await grant('fixed');
  co = await prepareCheckout(rich, [[7, 1], [15, 2]]);
  q = (await quote(rich, co.token, { points: '10000' })).data;
  assert.equal(q.pointsError, null);
  q = (await quote(rich, co.token, { couponId: fid, points: '10000' })).data;
  assert.deepEqual([q.couponDiscount, q.pointLimit, q.pointsError, q.canOrder], [3000, 8500, '사용 한도 초과', false]);
});

// ───────── SPEC-SHP ─────────

test('[SPEC-SHP-01] 상품 합계 40,000원 이상 무료, 미만 3,000원, 할인 전 기준', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  let co = await prepareCheckout(c, [[5, 1], [15, 1]]); // 40,000
  assert.equal(co.shippingFee, 0);
  const q = (await quote(c, co.token, { couponId: FIXED })).data; // 할인 후 37,000이어도 무료
  assert.equal(q.shippingFee, 0);
  assert.equal(q.total, 37000);
  await c.del('/api/cart/15');
  co = (await c.post('/api/checkout')).data; // 39,000
  assert.equal(co.shippingFee, 3000);
  assert.equal(co.total, 42000);
  await c.del('/api/cart/5');
  co = await prepareCheckout(c, [[3, 1], [15, 1]]); // 30,000: v1.1에서는 무료
  assert.equal(co.shippingFee, 3000);
});

test('[SPEC-SHP-02] 무료 배송까지 남은 금액, 무료면 0', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  let co = await prepareCheckout(c, [[1, 1]]); // 12,000
  assert.equal(co.freeShippingRemaining, 28000);
  await c.post('/api/cart', { productId: 7, qty: 1 });
  co = (await c.post('/api/checkout')).data; // 30,000
  assert.equal(co.freeShippingRemaining, 10000);
  await c.post('/api/cart', { productId: 6, qty: 2 });
  co = (await c.post('/api/checkout')).data; // 40,000
  assert.equal(co.freeShippingRemaining, 0);
  const js = (await c.get('/app.js')).data;
  assert.match(js, /원 더 담으면 무료 배송/);
});
