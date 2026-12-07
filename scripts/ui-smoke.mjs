// 헤드리스 Chrome으로 화면 흐름을 확인한다. 실행: npm run test:ui
// Chrome 경로가 기본값과 다르면 CHROME_PATH 환경 변수로 지정한다.
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from '../src/server.js';

const server = createServer({ testMode: true });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9333;
const profile = mkdtempSync(path.join(tmpdir(), 'ms-ui-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
let id = 0;
const pending = new Map();
function send(method, params = {}) {
  const mid = ++id;
  ws.send(JSON.stringify({ id: mid, method, params }));
  return new Promise((res, rej) => pending.set(mid, { res, rej }));
}
async function ev(expr) {
  const r = await send('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.text} ${JSON.stringify(r.exceptionDetails.exception?.description)}`);
  return r.result.value;
}
async function waitFor(expr, label, timeout = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { if (await ev(`return !!(${expr});`)) return; } catch { /* 재시도 */ }
    await sleep(50);
  }
  throw new Error(`대기 시간 초과: ${label}`);
}
const results = [];
async function check(label, fn) {
  try { await fn(); results.push(['PASS', label]); } catch (e) { results.push(['FAIL', label, e.message]); }
}
const go = (hash) => ev(`location.hash = ${JSON.stringify(hash)}; return true;`);
const text = (sel) => ev(`const el = document.querySelector(${JSON.stringify(sel)}); return el ? el.textContent : null;`);

try {
  let targets;
  for (let i = 0; i < 50; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); break; } catch { await sleep(100); }
  }
  const page = targets.find((t) => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  ws.addEventListener('message', (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id).res(d.result || d); pending.delete(d.id); }
  });
  await send('Runtime.enable');
  await fetch(`${BASE}/test/reset`, { method: 'POST' });
  await send('Page.navigate', { url: `${BASE}/#/cart` });
  await sleep(500);

  await check('LGN-01/B-11 비로그인으로 장바구니 → 로그인 화면(next=/cart)', async () => {
    await waitFor(`location.hash.startsWith('#/login')`, 'login');
    const h = await ev('return location.hash;');
    if (h !== '#/login?next=%2Fcart') throw new Error(h);
  });

  await check('LGN-03 공백만 입력하면 서버로 보내지 않고 문구 표시', async () => {
    await ev(`window.__loginCalls = 0; const f = window.fetch; window.fetch = (u, o) => { if (String(u).includes('/api/login')) window.__loginCalls++; return f(u, o); }; return true;`);
    await ev(`document.getElementById('email').value = '   '; document.getElementById('password').value = 'x'; document.getElementById('login-btn').click(); return true;`);
    await waitFor(`document.getElementById('login-msg').textContent.includes('이메일과 비밀번호를 입력해 주세요')`, 'empty msg');
    if (await ev('return window.__loginCalls;') !== 0) throw new Error('요청이 전송됨');
  });

  await check('LGN-02 틀린 비밀번호 문구', async () => {
    await ev(`document.getElementById('email').value = 'normal@minishop.test'; document.getElementById('password').value = 'wrong'; document.getElementById('login-btn').click(); return true;`);
    await waitFor(`document.getElementById('login-msg').textContent.includes('이메일 또는 비밀번호가 올바르지 않습니다')`, 'fail msg');
  });

  await check('B-11 로그인 후 원래 가려던 장바구니로 이동', async () => {
    await ev(`document.getElementById('password').value = 'normal1234'; document.getElementById('login-btn').click(); return true;`);
    await waitFor(`location.hash === '#/cart' && document.querySelector('h1')?.textContent === '장바구니'`, 'cart');
  });

  await check('PRD-02/03 목록: 검색·정렬, 결과 없음 문구', async () => {
    await go('#/products?q=%EC%85%94%EC%B8%A0&sort=price_desc');
    await waitFor(`document.querySelectorAll('.product').length === 2`, 'search');
    const ids = await ev(`return [...document.querySelectorAll('.product')].map(a => a.dataset.productId).join(',');`);
    if (ids !== '3,1') throw new Error(ids);
    await go('#/products?q=zzz');
    await waitFor(`document.querySelector('.msg.info')?.textContent === '검색 결과가 없습니다'`, 'no result');
  });

  await check('PRD-05 품절 상품 상세: 품절 표시, 담기 비활성', async () => {
    await go('#/products/4');
    await waitFor(`document.getElementById('add-btn')`, 'detail');
    const st = await ev(`return [document.getElementById('add-btn').disabled, document.querySelector('h1').textContent.includes('품절')];`);
    if (!st[0] || !st[1]) throw new Error(JSON.stringify(st));
  });

  await check('PRD-06/CART 상세에서 담기 → 장바구니 합계', async () => {
    await go('#/products/1');
    await waitFor(`document.getElementById('qty') && document.getElementById('stock').textContent === '50개'`, 'detail1');
    const def = await ev(`return document.getElementById('qty').value;`);
    if (def !== '1') throw new Error(`기본 수량 ${def}`);
    await ev(`document.getElementById('qty').value = '3'; document.getElementById('add-btn').click(); return true;`);
    await waitFor(`document.querySelector('#add-msg .msg.ok')`, 'added');
    await go('#/products/7');
    await waitFor(`document.getElementById('stock')?.textContent === '30개'`, 'detail7');
    await ev(`document.getElementById('add-btn').click(); return true;`);
    await waitFor(`document.querySelector('#add-msg .msg.ok')`, 'added7');
    await go('#/cart');
    await waitFor(`document.getElementById('subtotal')?.textContent === '54,000원'`, 'subtotal');
    const notice = await ev(`return document.body.textContent.includes('30,000원 이상 구매 시 무료 배송');`);
    if (!notice) throw new Error('무료 배송 문구 없음');
  });

  await check('CART-04 장바구니 수량 변경 시 합계 갱신', async () => {
    await ev(`const s = document.querySelector('tr[data-product-id="1"] .qty'); s.value = '1'; s.dispatchEvent(new Event('change')); return true;`);
    await waitFor(`document.getElementById('subtotal')?.textContent === '30,000원'`, 'subtotal2');
  });

  await check('ORD-01/B-06 주문서: 쿠폰 선택 시 포인트 비활성, 금액 재계산', async () => {
    await go('#/checkout');
    await waitFor(`document.getElementById('amt-total')?.textContent === '30,000원'`, 'checkout');
    await ev(`const r = document.querySelector('input[name="coupon"][value="2"]'); r.checked = true; r.dispatchEvent(new Event('change')); return true;`);
    await waitFor(`document.getElementById('amt-coupon')?.textContent === '-3,000원' && document.getElementById('amt-total').textContent === '27,000원'`, 'coupon applied');
    const dis = await ev(`return [document.getElementById('points').disabled, document.getElementById('points-all').disabled];`);
    if (!dis[0] || !dis[1]) throw new Error(JSON.stringify(dis));
  });

  await check('B-06/PNT-04 포인트 입력 시 쿠폰 비활성, 범위 밖이면 이유·주문 버튼 비활성', async () => {
    await ev(`const r = document.querySelector('input[name="coupon"][value=""]'); r.checked = true; r.dispatchEvent(new Event('change')); return true;`);
    await waitFor(`!document.getElementById('points').disabled && document.getElementById('amt-coupon').textContent === '-0원'`, 'coupon cleared');
    await ev(`const p = document.getElementById('points'); p.value = '500'; p.dispatchEvent(new Event('input')); return true;`);
    await waitFor(`document.getElementById('points-error').textContent.includes('최소 1,000P')`, 'min error');
    const st = await ev(`return [document.getElementById('order-btn').disabled, [...document.querySelectorAll('input[name="coupon"]')].every(r => r.disabled)];`);
    if (!st[0] || !st[1]) throw new Error(JSON.stringify(st));
  });

  await check('PNT-03/SHP-02 전액 사용, 무료 배송 남은 금액 표시 없음(30,000원)', async () => {
    await ev(`document.getElementById('points-all').click(); return true;`);
    await waitFor(`document.getElementById('points').value === '5000' && document.getElementById('amt-points').textContent === '-5,000원'`, 'all points');
    await waitFor(`!document.getElementById('order-btn').disabled`, 'order enabled');
    const ship = await ev(`return document.getElementById('shipping-notice').textContent;`);
    if (ship) throw new Error(ship);
  });

  let orderNo;
  await check('ORD-05/P-06 주문하기 → 처리 중 비활성 → 주문 완료 화면', async () => {
    const disabledRightAfter = await ev(`const b = document.getElementById('order-btn'); b.click(); return b.disabled;`);
    if (!disabledRightAfter) throw new Error('처리 중 버튼이 비활성화되지 않음');
    await waitFor(`location.hash.startsWith('#/complete/') && document.getElementById('order-no')`, 'complete');
    orderNo = await text('#order-no');
    if (!/^ORD-\d{8}-\d{4}$/.test(orderNo)) throw new Error(orderNo);
    const earn = await text('#order-earn');
    if (earn !== '250P') throw new Error(earn);
  });

  await check('HIS-01 주문 내역 목록', async () => {
    await go('#/orders');
    await waitFor(`document.querySelector('tr[data-order-no]')`, 'orders');
    const row = await ev(`return document.querySelector('tr[data-order-no]').textContent.replace(/\\s+/g, ' ').trim();`);
    if (!row.includes('베이직 반팔 티셔츠 외 1건') || !row.includes('25,000원') || !row.includes('결제 완료')) throw new Error(row);
  });

  await check('CNL-04/CNL-01 취소 확인창에 복원 정보, 취소 후 버튼 사라짐', async () => {
    await go(`#/orders/${orderNo}`);
    await waitFor(`document.getElementById('cancel-btn')`, 'cancel btn');
    await ev(`document.getElementById('cancel-btn').click(); return true;`);
    await waitFor(`document.getElementById('restore-points')`, 'modal');
    const info = await ev(`return [document.getElementById('restore-coupon').textContent, document.getElementById('restore-points').textContent];`);
    if (info[0] !== '없음' || info[1] !== '5,000P') throw new Error(JSON.stringify(info));
    await ev(`document.getElementById('cancel-confirm').click(); return true;`);
    await waitFor(`document.getElementById('order-status')?.textContent === '취소됨'`, 'cancelled');
    if (await ev(`return !!document.getElementById('cancel-btn');`)) throw new Error('취소 버튼이 남아 있음');
  });

  await check('P-08 내 정보: 포인트 복원, 쿠폰 목록', async () => {
    await go('#/me');
    await waitFor(`document.getElementById('my-points')?.textContent === '5,000P'`, 'me');
    const rows = await ev(`return document.querySelectorAll('tbody tr').length;`);
    if (rows !== 2) throw new Error(String(rows));
  });

  await check('LGN-04 로그아웃 → 로그인 화면', async () => {
    await ev(`document.getElementById('logout-btn').click(); return true;`);
    await waitFor(`location.hash === '#/login'`, 'logout');
  });
} catch (e) {
  results.push(['FAIL', '실행 오류', e.message]);
} finally {
  for (const r of results) console.log(r.join(' | '));
  const failed = results.filter((r) => r[0] === 'FAIL').length;
  console.log(`\n통과 ${results.length - failed} / 실패 ${failed}`);
  try { ws?.close(); } catch { /* 무시 */ }
  chrome.kill();
  server.close();
  process.exitCode = failed ? 1 : 0;
}
