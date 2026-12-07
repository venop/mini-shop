import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, resetAll, loggedIn, ACCOUNTS } from './helpers.js';

let srv;
before(async () => { srv = await startServer(); });
after(async () => { await srv.close(); });
beforeEach(async () => { await resetAll(srv.base); });

// ───────── SPEC-LGN ─────────

test('[SPEC-LGN-01] 이메일·비밀번호로 로그인하면 세션이 생긴다', async () => {
  const c = client(srv.base);
  const r = await c.login(ACCOUNTS.normal);
  assert.equal(r.status, 200);
  assert.equal(r.data.email, ACCOUNTS.normal.email);
  const s = await c.get('/api/session');
  assert.equal(s.data.loggedIn, true);
});

test('[SPEC-LGN-01] 비로그인은 상품 목록·상세만 되고 장바구니·주문·내 정보는 401', async () => {
  const c = client(srv.base);
  assert.equal((await c.get('/api/products')).status, 200);
  assert.equal((await c.get('/api/products/1')).status, 200);
  for (const [m, p] of [['GET', '/api/cart'], ['POST', '/api/cart'], ['POST', '/api/checkout'], ['GET', '/api/orders'], ['POST', '/api/orders'], ['GET', '/api/me']]) {
    const r = await c.req(m, p, m === 'POST' ? {} : undefined);
    assert.equal(r.status, 401, `${m} ${p}`);
    assert.equal(r.data.code, 'LOGIN_REQUIRED');
  }
});

test('[SPEC-LGN-01] 화면은 서버가 제공한다', async () => {
  const c = client(srv.base);
  const html = await c.get('/');
  assert.equal(html.status, 200);
  assert.match(html.headers.get('content-type'), /text\/html/);
  assert.equal((await c.get('/app.js')).status, 200);
  assert.equal((await c.get('/style.css')).status, 200);
});

test('[SPEC-LGN-02] 이메일이나 비밀번호가 틀리면 같은 문구', async () => {
  const c = client(srv.base);
  const wrongPw = await c.login({ email: ACCOUNTS.normal.email, password: 'nope' });
  const wrongEmail = await c.login({ email: 'nobody@minishop.test', password: ACCOUNTS.normal.password });
  for (const r of [wrongPw, wrongEmail]) {
    assert.equal(r.status, 401);
    assert.equal(r.data.error, '이메일 또는 비밀번호가 올바르지 않습니다');
  }
});

test('[SPEC-LGN-03] 빈 값이나 공백만 입력하면 입력 요청 문구 (화면은 전송 전에 표시)', async () => {
  const c = client(srv.base);
  for (const body of [{ email: '', password: 'x' }, { email: 'a@b.c', password: '   ' }, { email: '  ', password: '' }, {}]) {
    const r = await c.login(body);
    assert.equal(r.status, 400);
    assert.equal(r.data.error, '이메일과 비밀번호를 입력해 주세요');
  }
  const js = (await c.get('/app.js')).data;
  assert.match(js, /이메일과 비밀번호를 입력해 주세요/);
});

test('[SPEC-LGN-04] 로그아웃 후 다시 로그인해도 장바구니가 유지된다', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  await c.post('/api/cart', { productId: 1, qty: 2 });
  const out = await c.post('/api/logout');
  assert.equal(out.status, 200);
  assert.equal((await c.get('/api/cart')).status, 401);
  await c.login(ACCOUNTS.normal);
  const cart = await c.get('/api/cart');
  assert.deepEqual(cart.data.items.map((i) => [i.productId, i.qty]), [[1, 2]]);
});

test('[SPEC-LGN-04] 로그인 실패를 반복해도 잠기지 않는다', async () => {
  const c = client(srv.base);
  for (let i = 0; i < 10; i++) await c.login({ email: ACCOUNTS.normal.email, password: 'bad' });
  assert.equal((await c.login(ACCOUNTS.normal)).status, 200);
});

// ───────── SPEC-PRD ─────────

test('[SPEC-PRD-01] 상품 20개, 카테고리 3개, 기본 등록순', async () => {
  const c = client(srv.base);
  const r = await c.get('/api/products');
  assert.equal(r.data.items.length, 20);
  assert.deepEqual(r.data.categories, ['의류', '잡화', '생활']);
  assert.deepEqual(r.data.items.map((p) => p.id), Array.from({ length: 20 }, (_, i) => i + 1));
  assert.deepEqual(new Set(r.data.items.map((p) => p.category)), new Set(['의류', '잡화', '생활']));
});

test('[SPEC-PRD-01] 초기 상품: 가격 1,000~50,000원, 재고 0·1 상품, 같은 가격 2개', async () => {
  const c = client(srv.base);
  const items = (await c.get('/api/products')).data.items;
  assert.ok(items.every((p) => p.price >= 1000 && p.price <= 50000));
  assert.equal(items.filter((p) => p.stock === 0).length, 1);
  assert.equal(items.filter((p) => p.stock === 1).length, 1);
  const counts = {};
  for (const p of items) counts[p.price] = (counts[p.price] || 0) + 1;
  assert.deepEqual(Object.values(counts).filter((n) => n > 1), [2]);
});

test('[SPEC-PRD-02] 가격 낮은/높은 순, 같은 가격은 등록순', async () => {
  const c = client(srv.base);
  const asc = (await c.get('/api/products?sort=price_asc')).data.items;
  const desc = (await c.get('/api/products?sort=price_desc')).data.items;
  for (let i = 1; i < asc.length; i++) {
    assert.ok(asc[i - 1].price < asc[i].price || (asc[i - 1].price === asc[i].price && asc[i - 1].id < asc[i].id));
    assert.ok(desc[i - 1].price > desc[i].price || (desc[i - 1].price === desc[i].price && desc[i - 1].id < desc[i].id));
  }
  const tie = asc.filter((p) => p.price === 15000).map((p) => p.id);
  assert.deepEqual(tie, [10, 14]);
  assert.deepEqual(desc.filter((p) => p.price === 15000).map((p) => p.id), [10, 14]);
});

test('[SPEC-PRD-02][B-15] 이름순은 가나다 오름차순, 영문 대소문자 무시', async () => {
  const c = client(srv.base);
  const names = (await c.get('/api/products?sort=name')).data.items.map((p) => p.name);
  const expected = names.slice().sort(new Intl.Collator('ko', { sensitivity: 'accent' }).compare);
  assert.deepEqual(names, expected);
  assert.ok(names.indexOf('가죽 카드지갑') < names.indexOf('후드 집업'));
});

test('[SPEC-PRD-02] 잘못된 정렬 값은 거절', async () => {
  const c = client(srv.base);
  assert.equal((await c.get('/api/products?sort=random')).status, 400);
});

test('[SPEC-PRD-03] 부분 일치, 대소문자 무시, 앞뒤 공백 제거', async () => {
  const c = client(srv.base);
  const r1 = await c.get(`/api/products?q=${encodeURIComponent('  denim ')}`);
  assert.deepEqual(r1.data.items.map((p) => p.id), [2]);
  const r2 = await c.get(`/api/products?q=${encodeURIComponent('셔츠')}`);
  assert.deepEqual(r2.data.items.map((p) => p.id), [1, 3]);
  const r3 = await c.get(`/api/products?q=${encodeURIComponent('LEATHER')}`);
  assert.deepEqual(r3.data.items.map((p) => p.id), [9]);
});

test('[SPEC-PRD-03] 결과가 없으면 "검색 결과가 없습니다"', async () => {
  const c = client(srv.base);
  const r = await c.get(`/api/products?q=${encodeURIComponent('없는상품')}`);
  assert.equal(r.data.items.length, 0);
  assert.equal(r.data.message, '검색 결과가 없습니다');
});

test('[SPEC-PRD-03][B-04] 30자까지 허용, 넘으면 오류, 공백만이면 전체 목록', async () => {
  const c = client(srv.base);
  const ok = await c.get(`/api/products?q=${encodeURIComponent(` ${'a'.repeat(30)} `)}`);
  assert.equal(ok.status, 200);
  const over = await c.get(`/api/products?q=${'a'.repeat(31)}`);
  assert.equal(over.status, 400);
  assert.equal(over.data.error, '검색어는 최대 30자입니다');
  const blank = await c.get(`/api/products?q=${encodeURIComponent('   ')}`);
  assert.equal(blank.data.items.length, 20);
  const html = (await c.get('/app.js')).data;
  assert.match(html, /maxlength="30"/);
});

test('[SPEC-PRD-04] 카테고리 필터와 검색·정렬이 함께 적용된다', async () => {
  const c = client(srv.base);
  const r = await c.get(`/api/products?category=${encodeURIComponent('잡화')}&q=${encodeURIComponent('E')}&sort=price_desc`);
  assert.deepEqual(r.data.items.map((p) => p.id), [11, 9]);
  const r2 = await c.get(`/api/products?category=${encodeURIComponent('생활')}&sort=price_asc`);
  assert.ok(r2.data.items.every((p) => p.category === '생활'));
  assert.equal(r2.data.items[0].id, 15);
});

test('[SPEC-PRD-05] 재고 0 상품은 품절 표시, 담을 수 없음', async () => {
  const c = await loggedIn(srv.base, ACCOUNTS.normal);
  const list = (await c.get('/api/products')).data.items;
  assert.equal(list.find((p) => p.id === 4).soldOut, true);
  assert.equal((await c.get('/api/products/4')).data.soldOut, true);
  const add = await c.post('/api/cart', { productId: 4, qty: 1 });
  assert.equal(add.status, 409);
  assert.equal((await c.get('/api/cart')).data.items.length, 0);
});

test('[SPEC-PRD-06] 상세는 상품명·가격·남은 재고·수량 상한을 준다', async () => {
  const c = client(srv.base);
  const p = (await c.get('/api/products/8')).data;
  assert.deepEqual({ name: p.name, price: p.price, stock: p.stock, maxQty: p.maxQty }, { name: '가죽 카드지갑', price: 25000, stock: 1, maxQty: 1 });
  assert.equal((await c.get('/api/products/1')).data.maxQty, 10);
  assert.equal((await c.get('/api/products/999')).status, 404);
});
