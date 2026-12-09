import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, resetAll, loggedIn, prepareCheckout, ACCOUNTS } from './helpers.js';

let srv;
let tc;
before(async () => { srv = await startServer(); tc = client(srv.base); });
after(async () => { await srv.close(); });
beforeEach(async () => { await resetAll(srv.base); });

const FIXED = 1;
const stockOf = async (id) => (await tc.get(`/api/products/${id}`)).data.stock;

// ───────── SPEC-ORD ─────────

test('[SPEC-ORD-01] 주문서는 금액 항목을 모두 주고, 선택을 바꾸면 다시 계산한다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const co = await prepareCheckout(c, [[1, 1], [7, 1]]); // 30,000 (배송비 3,000)
  for (const k of ['subtotal', 'couponDiscount', 'pointsUsed', 'shippingFee', 'total', 'earnPoints']) assert.equal(typeof co[k], 'number', k);
  assert.deepEqual([co.subtotal, co.couponDiscount, co.pointsUsed, co.shippingFee, co.total, co.earnPoints], [30000, 0, 0, 3000, 33000, 300]);
  const q1 = (await c.post('/api/checkout/quote', { token: co.token, couponId: 2 })).data;
  assert.deepEqual([q1.couponDiscount, q1.total, q1.earnPoints], [3000, 30000, 270]);
  const q2 = (await c.post('/api/checkout/quote', { token: co.token, points: 2500 })).data;
  assert.deepEqual([q2.couponDiscount, q2.pointsUsed, q2.total, q2.earnPoints], [0, 2500, 30500, 275]);
  const q3 = (await c.post('/api/checkout/quote', { token: co.token, couponId: 2, points: 2500 })).data;
  assert.deepEqual([q3.couponDiscount, q3.pointsUsed, q3.total, q3.earnPoints], [3000, 2500, 27500, 245]);
});

test('[SPEC-ORD-02] 재고가 모자라면 "재고가 부족합니다"', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const co = await prepareCheckout(c, [[1, 3]]);
  await tc.post('/test/stock', { productId: 1, stock: 2 });
  const r = await c.post('/api/orders', { token: co.token });
  assert.equal(r.status, 409);
  assert.equal(r.data.error, '재고가 부족합니다');
  assert.equal(await stockOf(1), 2);
});

test('[SPEC-ORD-02] 재고 1개를 두 계정이 동시에 주문하면 먼저 처리된 쪽만 성공', async () => {
  const a = await loggedIn(srv.base, ACCOUNTS.normal);
  const b = await loggedIn(srv.base, ACCOUNTS.rich);
  const ca = await prepareCheckout(a, [[8, 1]]);
  const cb = await prepareCheckout(b, [[8, 1]]);
  const [ra, rb] = await Promise.all([a.post('/api/orders', { token: ca.token }), b.post('/api/orders', { token: cb.token })]);
  const statuses = [ra.status, rb.status].sort();
  assert.deepEqual(statuses, [201, 409]);
  const failed = ra.status === 409 ? ra : rb;
  assert.equal(failed.data.error, '재고가 부족합니다');
  assert.equal(await stockOf(8), 0);
});

test('[SPEC-ORD-02][B-09] 주문서를 연 뒤 장바구니가 바뀌면 주문하지 않는다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const co = await prepareCheckout(c, [[1, 1], [6, 1]]);
  await c.patch('/api/cart/1', { qty: 2 });
  const r = await c.post('/api/orders', { token: co.token });
  assert.equal(r.status, 409);
  assert.equal(r.data.error, '장바구니가 변경되었습니다. 다시 확인해 주세요');
  // 원래 구성으로 되돌리면 바뀌지 않은 것으로 본다 (담은 순서는 무관)
  await c.patch('/api/cart/1', { qty: 1 });
  await c.del('/api/cart/1');
  await c.post('/api/cart', { productId: 1, qty: 1 });
  const ok = await c.post('/api/orders', { token: co.token });
  assert.equal(ok.status, 201);
});

test('[SPEC-ORD-02][B-08] 재확인 실패 문구와 확인 순서', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const co = await prepareCheckout(c, [[2, 1]]);
  // 쿠폰: 보유하지 않은 쿠폰
  let r = await c.post('/api/orders', { token: co.token, couponId: 999 });
  assert.equal(r.data.error, '쿠폰을 사용할 수 없습니다 (보유하지 않은 쿠폰)');
  // 포인트: 보유 포인트 초과 (다른 곳에서 포인트가 줄어든 경우)
  await tc.post('/test/points', { email: ACCOUNTS.normal.email, points: 1500 });
  r = await c.post('/api/orders', { token: co.token, points: 2000 });
  assert.equal(r.data.error, '포인트를 사용할 수 없습니다 (보유 포인트 초과)');
  // 쿠폰 만료 + 재고 부족 + 장바구니 변경이 겹치면 장바구니 변경이 먼저
  await tc.post('/test/clock', { now: '2028-01-01T00:00:00+09:00' });
  r = await c.post('/api/orders', { token: co.token, couponId: FIXED });
  assert.equal(r.data.error, '쿠폰을 사용할 수 없습니다 (기간 만료)');
  await tc.post('/test/stock', { productId: 2, stock: 0 });
  r = await c.post('/api/orders', { token: co.token, couponId: FIXED });
  assert.equal(r.data.error, '재고가 부족합니다');
  await c.post('/api/cart', { productId: 1, qty: 1 });
  r = await c.post('/api/orders', { token: co.token, couponId: FIXED });
  assert.equal(r.data.error, '장바구니가 변경되었습니다. 다시 확인해 주세요');
  // 실패한 주문은 아무것도 바꾸지 않는다
  const me = (await c.get('/api/me')).data;
  assert.equal(me.points, 1500);
  assert.equal(me.coupons.length, 2);
  assert.equal((await c.get('/api/orders')).data.orders.length, 0);
});

test('[SPEC-ORD-03] 주문 완료 시 재고·쿠폰·포인트·장바구니가 함께 반영된다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const before1 = await stockOf(1);
  const before6 = await stockOf(6);
  let co = await prepareCheckout(c, [[1, 2], [6, 3]]);
  let r = await c.post('/api/orders', { token: co.token, couponId: FIXED });
  assert.equal(r.status, 201);
  assert.equal(await stockOf(1), before1 - 2);
  assert.equal(await stockOf(6), before6 - 3);
  let me = (await c.get('/api/me')).data;
  assert.ok(!me.coupons.some((k) => k.id === FIXED));
  assert.equal((await c.get('/api/cart')).data.items.length, 0);
  co = await prepareCheckout(c, [[2, 1]]);
  r = await c.post('/api/orders', { token: co.token, points: 4000 });
  me = (await c.get('/api/me')).data;
  assert.equal(me.points, 1000);
});

test('[SPEC-ORD-04][B-02] 주문 번호 형식과 날짜별 일련번호, 상태', async () => {
  const a = await loggedIn(srv.base, ACCOUNTS.normal);
  const b = await loggedIn(srv.base, ACCOUNTS.rich);
  const o1 = (await a.post('/api/orders', { token: (await prepareCheckout(a, [[1, 1]])).token })).data.order;
  const o2 = (await b.post('/api/orders', { token: (await prepareCheckout(b, [[1, 1]])).token })).data.order;
  assert.equal(o1.orderNo, 'ORD-20261207-0001');
  assert.equal(o2.orderNo, 'ORD-20261207-0002');
  assert.equal(o1.statusLabel, '결제 완료');
  // KST 기준 날짜: UTC로는 12월 7일 15:00이지만 KST로는 12월 8일
  await tc.post('/test/clock', { now: '2026-12-07T15:00:00Z' });
  const o3 = (await a.post('/api/orders', { token: (await prepareCheckout(a, [[1, 1]])).token })).data.order;
  assert.equal(o3.orderNo, 'ORD-20261208-0001');
  await tc.post('/test/reset');
  await tc.post('/test/clock', { now: '2026-12-07T10:00:00+09:00' });
  const a2 = await loggedIn(srv.base, ACCOUNTS.normal);
  const o4 = (await a2.post('/api/orders', { token: (await prepareCheckout(a2, [[1, 1]])).token })).data.order;
  assert.equal(o4.orderNo, 'ORD-20261207-0001');
});

test('[SPEC-ORD-05][B-10] 같은 주문서로 연달아 요청해도 주문은 하나', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const co = await prepareCheckout(c, [[1, 1]]);
  const rs = await Promise.all([1, 2, 3].map(() => c.post('/api/orders', { token: co.token })));
  const nos = new Set(rs.map((r) => r.data.order.orderNo));
  assert.equal(nos.size, 1);
  assert.equal(rs.filter((r) => r.status === 201).length, 1);
  assert.equal((await c.get('/api/orders')).data.orders.length, 1);
  assert.equal(await stockOf(1), 49);
  const js = (await c.get('/app.js')).data;
  assert.match(js, /st\.submitting/);
});

test('[SPEC-ORD-06] 168시간이 되는 시각부터 구매 확정, 적립 포인트가 더해진다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const co = await prepareCheckout(c, [[2, 1]]); // 45,000 → 적립 450
  const o = (await c.post('/api/orders', { token: co.token })).data.order;
  await tc.post('/test/clock', { now: '2026-12-14T09:59:59+09:00' });
  assert.equal((await c.get(`/api/orders/${o.orderNo}`)).data.statusLabel, '결제 완료');
  assert.equal((await c.get('/api/me')).data.points, 5000);
  await tc.post('/test/clock', { now: '2026-12-14T10:00:00+09:00' });
  const list = (await c.get('/api/orders')).data.orders;
  assert.equal(list[0].statusLabel, '구매 확정');
  assert.equal((await c.get('/api/me')).data.points, 5450);
  // 다시 조회해도 두 번 적립되지 않는다
  await c.get('/api/orders');
  assert.equal((await c.get('/api/me')).data.points, 5450);
});

test('[SPEC-ORD-06] 취소된 주문은 확정되지 않는다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const o = (await c.post('/api/orders', { token: (await prepareCheckout(c, [[2, 1]])).token })).data.order;
  await c.post(`/api/orders/${o.orderNo}/cancel`);
  await tc.post('/test/clock', { now: '2027-01-30T00:00:00+09:00' });
  assert.equal((await c.get(`/api/orders/${o.orderNo}`)).data.statusLabel, '취소됨');
  assert.equal((await c.get('/api/me')).data.points, 5000);
});

// ───────── SPEC-HIS ─────────

test('[SPEC-HIS-01][B-12] 주문 목록은 최신순, 번호·주문일·대표 상품(외 N건)·결제 금액·상태', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const o1 = (await c.post('/api/orders', { token: (await prepareCheckout(c, [[6, 1]])).token })).data.order;
  await tc.post('/test/clock', { now: '2026-12-08T11:00:00+09:00' });
  const o2 = (await c.post('/api/orders', { token: (await prepareCheckout(c, [[7, 1], [1, 2], [15, 1]])).token })).data.order;
  const list = (await c.get('/api/orders')).data.orders;
  assert.deepEqual(list.map((o) => o.orderNo), [o2.orderNo, o1.orderNo]);
  assert.deepEqual(list[0], {
    orderNo: o2.orderNo, orderedAt: '2026-12-08 11:00:00', orderDate: '2026-12-08', summaryName: '캔버스 토트백 외 2건',
    total: 18000 + 24000 + 1000, status: 'paid', statusLabel: '결제 완료',
  });
  assert.equal(list[1].summaryName, 'Wool Socks');
  assert.equal(list[1].total, 8000);
});

test('[SPEC-HIS-01] 같은 시각의 주문도 나중 주문이 위', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const o1 = (await c.post('/api/orders', { token: (await prepareCheckout(c, [[6, 1]])).token })).data.order;
  const o2 = (await c.post('/api/orders', { token: (await prepareCheckout(c, [[6, 1]])).token })).data.order;
  assert.deepEqual((await c.get('/api/orders')).data.orders.map((o) => o.orderNo), [o2.orderNo, o1.orderNo]);
});

test('[SPEC-HIS-02] 주문 상세는 상품별 금액과 금액 항목을 주문 당시 값으로 보여 준다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const o = (await c.post('/api/orders', { token: (await prepareCheckout(c, [[1, 2], [15, 3]])).token, points: 1000 })).data.order;
  const d = (await c.get(`/api/orders/${o.orderNo}`)).data;
  assert.deepEqual(d.items.map((i) => [i.name, i.price, i.qty, i.lineTotal]), [['베이직 반팔 티셔츠', 12000, 2, 24000], ['극세사 수건', 1000, 3, 3000]]);
  assert.deepEqual([d.subtotal, d.couponDiscount, d.pointsUsed, d.shippingFee, d.total, d.earnPoints], [27000, 0, 1000, 3000, 29000, 260]);
  // 이후 상품 데이터가 바뀌어도 지난 주문은 그대로
  const { getState } = await import('../src/shop.js');
  getState().products.find((p) => p.id === 1).price = 99000;
  const d2 = (await c.get(`/api/orders/${o.orderNo}`)).data;
  assert.equal(d2.items[0].price, 12000);
  assert.equal(d2.total, 29000);
});

test('[SPEC-HIS-02] 다른 계정의 주문은 볼 수 없다', async () => {
  const a = await loggedIn(srv.base, ACCOUNTS.normal);
  const b = await loggedIn(srv.base, ACCOUNTS.rich);
  const o = (await a.post('/api/orders', { token: (await prepareCheckout(a, [[1, 1]])).token })).data.order;
  assert.equal((await b.get(`/api/orders/${o.orderNo}`)).status, 404);
  assert.equal((await b.post(`/api/orders/${o.orderNo}/cancel`)).status, 404);
});

// ───────── SPEC-CNL ─────────

test('[SPEC-CNL-01] 결제 완료만 취소 가능, 구매 확정은 취소 불가·버튼 없음', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const o = (await c.post('/api/orders', { token: (await prepareCheckout(c, [[1, 1]])).token })).data.order;
  assert.equal(o.canCancel, true);
  await tc.post('/test/clock', { now: '2026-12-14T10:00:00+09:00' });
  const d = (await c.get(`/api/orders/${o.orderNo}`)).data;
  assert.equal(d.canCancel, false);
  const r = await c.post(`/api/orders/${o.orderNo}/cancel`);
  assert.equal(r.status, 409);
  assert.equal(r.data.error, '구매 확정된 주문은 취소할 수 없습니다');
});

test('[SPEC-CNL-02] 취소하면 재고·쿠폰·포인트가 함께 복원된다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const s1 = await stockOf(1);
  const o1 = (await c.post('/api/orders', { token: (await prepareCheckout(c, [[1, 3]])).token, couponId: FIXED })).data.order;
  const o2 = (await c.post('/api/orders', { token: (await prepareCheckout(c, [[2, 1]])).token, points: 3000 })).data.order;
  assert.equal(await stockOf(1), s1 - 3);
  assert.equal((await c.get('/api/me')).data.points, 2000);
  const r1 = await c.post(`/api/orders/${o1.orderNo}/cancel`);
  assert.equal(r1.data.statusLabel, '취소됨');
  assert.equal(await stockOf(1), s1);
  assert.ok((await c.get('/api/me')).data.coupons.some((k) => k.id === FIXED));
  await c.post(`/api/orders/${o2.orderNo}/cancel`);
  assert.equal((await c.get('/api/me')).data.points, 5000);
  assert.equal(await stockOf(2), 20);
});

test('[v2 SPEC-CNL-02·04] 쿠폰과 포인트를 함께 쓴 주문은 둘 다 보여 주고 둘 다 복원한다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal); // 5,000P
  const o = (await c.post('/api/orders', { token: (await prepareCheckout(c, [[2, 1]])).token, couponId: FIXED, points: 2000 })).data.order;
  assert.deepEqual([o.couponDiscount, o.pointsUsed, o.total], [3000, 2000, 40000]);
  const pv = (await c.get(`/api/orders/${o.orderNo}`)).data.cancelPreview;
  assert.deepEqual({ name: pv.coupon.name, points: pv.points }, { name: '정액 쿠폰', points: 2000 });
  let me = (await c.get('/api/me')).data;
  assert.equal(me.points, 3000);
  await c.post(`/api/orders/${o.orderNo}/cancel`);
  me = (await c.get('/api/me')).data;
  assert.equal(me.points, 5000);
  assert.ok(me.coupons.some((k) => k.id === FIXED));
});

test('[SPEC-CNL-03] 취소된 주문은 다시 취소할 수 없고, 연달아 눌러도 한 번만 처리', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const o = (await c.post('/api/orders', { token: (await prepareCheckout(c, [[1, 2]])).token, points: 1000 })).data.order;
  const rs = await Promise.all([1, 2, 3].map(() => c.post(`/api/orders/${o.orderNo}/cancel`)));
  assert.equal(rs.filter((r) => r.status === 200).length, 1);
  assert.ok(rs.filter((r) => r.status !== 200).every((r) => r.data.error === '이미 취소된 주문입니다'));
  assert.equal(await stockOf(1), 50);
  assert.equal((await c.get('/api/me')).data.points, 5000);
});

test('[SPEC-CNL-04] 취소 전에 복원되는 쿠폰·포인트 정보를 준다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const o1 = (await c.post('/api/orders', { token: (await prepareCheckout(c, [[2, 1]])).token, couponId: FIXED })).data.order;
  const o2 = (await c.post('/api/orders', { token: (await prepareCheckout(c, [[2, 1]])).token, points: 1234 })).data.order;
  const p1 = (await c.get(`/api/orders/${o1.orderNo}`)).data.cancelPreview;
  assert.deepEqual({ name: p1.coupon.name, expired: p1.coupon.expired, points: p1.points }, { name: '정액 쿠폰', expired: false, points: 0 });
  const p2 = (await c.get(`/api/orders/${o2.orderNo}`)).data.cancelPreview;
  assert.deepEqual(p2, { coupon: null, points: 1234 });
  const js = (await c.get('/app.js')).data;
  assert.match(js, /복원되는 쿠폰/);
  assert.match(js, /복원되는 포인트/);
});
