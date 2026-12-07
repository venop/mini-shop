// mini-shop 화면. 금액은 모두 서버가 준 값을 표시만 한다.
const app = document.getElementById('app');
const modalRoot = document.getElementById('modal-root');
const PROTECTED = ['cart', 'checkout', 'complete', 'orders', 'me'];

let session = { loggedIn: false, email: null };
let renderSeq = 0;

// ───────── 공통 ─────────

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const won = (n) => `${Number(n).toLocaleString('ko-KR')}원`;
const pt = (n) => `${Number(n).toLocaleString('ko-KR')}P`;

async function api(method, url, body) {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  let data = {};
  try { data = await res.json(); } catch { /* 본문 없음 */ }
  if (res.status === 401 && data.code === 'LOGIN_REQUIRED') {
    session = { loggedIn: false, email: null };
    goLogin();
    throw new Error('LOGIN_REQUIRED');
  }
  return { ok: res.ok, status: res.status, data };
}

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/products';
  const [pathPart, queryPart = ''] = raw.split('?');
  const segs = pathPart.split('/').filter(Boolean);
  return { raw, segs, params: new URLSearchParams(queryPart) };
}

function goLogin() {
  const { raw } = parseHash();
  if (raw.startsWith('/login')) return;
  location.hash = `#/login?next=${encodeURIComponent(raw)}`;
}

function msg(type, text) {
  return text ? `<div class="msg ${type}" role="${type === 'error' ? 'alert' : 'status'}">${esc(text)}</div>` : '';
}

function renderSessionArea() {
  const area = document.getElementById('session-area');
  if (session.loggedIn) {
    area.innerHTML = `<span>${esc(session.email)}</span><button id="logout-btn" type="button">로그아웃</button>`;
    document.getElementById('logout-btn').onclick = async () => {
      await api('POST', '/api/logout');
      session = { loggedIn: false, email: null };
      renderSessionArea();
      location.hash = '#/login';
    };
  } else {
    area.innerHTML = '<a href="#/login">로그인</a>';
  }
}

function markNav(name) {
  document.querySelectorAll('#nav a[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === name));
}

async function refreshSession() {
  const r = await api('GET', '/api/session');
  session = { loggedIn: !!r.data.loggedIn, email: r.data.email };
  renderSessionArea();
}

// ───────── 라우터 ─────────

async function route() {
  const seq = ++renderSeq;
  modalRoot.innerHTML = '';
  const { segs, params } = parseHash();
  const page = segs[0] || 'products';
  await refreshSession();
  if (seq !== renderSeq) return;
  markNav(page === 'complete' ? 'orders' : page);

  if (PROTECTED.includes(page) && !session.loggedIn) return goLogin();

  try {
    if (page === 'login') return renderLogin(params);
    if (page === 'products' && segs[1]) return await renderProductDetail(Number(segs[1]));
    if (page === 'products') return await renderProductList(params);
    if (page === 'cart') return await renderCart();
    if (page === 'checkout') return await renderCheckout();
    if (page === 'complete') return await renderComplete(segs[1]);
    if (page === 'orders' && segs[1]) return await renderOrderDetail(segs[1]);
    if (page === 'orders') return await renderOrders();
    if (page === 'me') return await renderMe();
    location.hash = '#/products';
  } catch (e) {
    if (e.message !== 'LOGIN_REQUIRED') app.innerHTML = msg('error', '화면을 불러오지 못했습니다');
  }
}

window.addEventListener('hashchange', route);
route();

// ───────── P-01 로그인 ─────────

function renderLogin(params) {
  const next = params.get('next');
  app.innerHTML = `
    <div class="card login-box">
      <h1>로그인</h1>
      <form id="login-form" novalidate>
        <label for="email">이메일</label>
        <input id="email" name="email" type="email" autocomplete="username">
        <label for="password">비밀번호</label>
        <input id="password" name="password" type="password" autocomplete="current-password">
        <div id="login-msg"></div>
        <button class="primary" id="login-btn" type="submit">로그인</button>
      </form>
    </div>`;
  const form = document.getElementById('login-form');
  const out = document.getElementById('login-msg');
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const email = form.email.value;
    const password = form.password.value;
    if (email.trim() === '' || password.trim() === '') {
      out.innerHTML = msg('error', '이메일과 비밀번호를 입력해 주세요');
      return;
    }
    const btn = document.getElementById('login-btn');
    btn.disabled = true;
    const r = await api('POST', '/api/login', { email, password });
    btn.disabled = false;
    if (!r.ok) {
      out.innerHTML = msg('error', r.data.error);
      return;
    }
    session = { loggedIn: true, email: r.data.email };
    renderSessionArea();
    const target = next && next.startsWith('/') && !next.startsWith('/login') ? next : '/products';
    location.hash = `#${target}`;
  };
}

// ───────── P-02 상품 목록 ─────────

async function renderProductList(params) {
  const category = params.get('category') || '';
  const q = params.get('q') || '';
  const sort = params.get('sort') || 'registered';
  const qs = new URLSearchParams({ category, q, sort });
  const r = await api('GET', `/api/products?${qs}`);
  const cats = r.data.categories || ['의류', '잡화', '생활'];

  let list;
  if (!r.ok) list = msg('error', r.data.error);
  else if (r.data.items.length === 0) list = msg('info', r.data.message);
  else {
    list = `<div class="grid">${r.data.items.map((p) => `
      <a class="product" href="#/products/${p.id}" data-product-id="${p.id}">
        <div class="name">${esc(p.name)}${p.soldOut ? '<span class="badge soldout">품절</span>' : ''}</div>
        <div class="cat">${esc(p.category)}</div>
        <div class="price">${won(p.price)}</div>
      </a>`).join('')}</div>`;
  }

  app.innerHTML = `
    <h1>상품 목록</h1>
    <form id="filter-form" class="filters">
      <select name="category" aria-label="카테고리">
        <option value="">전체</option>
        ${cats.map((c) => `<option value="${esc(c)}" ${c === category ? 'selected' : ''}>${esc(c)}</option>`).join('')}
      </select>
      <input name="q" type="search" maxlength="30" placeholder="상품명 검색" value="${esc(q)}" aria-label="검색어">
      <select name="sort" aria-label="정렬">
        <option value="registered" ${sort === 'registered' ? 'selected' : ''}>등록순</option>
        <option value="price_asc" ${sort === 'price_asc' ? 'selected' : ''}>가격 낮은 순</option>
        <option value="price_desc" ${sort === 'price_desc' ? 'selected' : ''}>가격 높은 순</option>
        <option value="name" ${sort === 'name' ? 'selected' : ''}>이름순</option>
      </select>
      <button type="submit">검색</button>
    </form>
    ${list}`;

  const form = document.getElementById('filter-form');
  const apply = () => {
    const next = new URLSearchParams();
    if (form.category.value) next.set('category', form.category.value);
    if (form.q.value) next.set('q', form.q.value);
    if (form.sort.value !== 'registered') next.set('sort', form.sort.value);
    const s = next.toString();
    location.hash = `#/products${s ? `?${s}` : ''}`;
  };
  form.onsubmit = (ev) => { ev.preventDefault(); apply(); };
  form.category.onchange = apply;
  form.sort.onchange = apply;
}

// ───────── P-03 상품 상세 ─────────

async function renderProductDetail(id) {
  const r = await api('GET', `/api/products/${id}`);
  if (!r.ok) {
    app.innerHTML = msg('error', r.data.error) + '<a href="#/products">상품 목록으로</a>';
    return;
  }
  const p = r.data;
  const options = Array.from({ length: p.maxQty }, (_, i) => `<option value="${i + 1}" ${i === 0 ? 'selected' : ''}>${i + 1}</option>`).join('');
  app.innerHTML = `
    <p><a href="#/products">← 상품 목록</a></p>
    <div class="card">
      <h1>${esc(p.name)}${p.soldOut ? '<span class="badge soldout">품절</span>' : ''}</h1>
      <p class="muted">${esc(p.category)}</p>
      <p>가격: <span class="price" id="price">${won(p.price)}</span></p>
      <p>남은 재고: <span id="stock">${p.stock}개</span></p>
      <div class="actions">
        <label>수량
          <select id="qty" ${p.soldOut ? 'disabled' : ''}>${p.soldOut ? '<option value="1">1</option>' : options}</select>
        </label>
        <button class="primary" id="add-btn" type="button" ${p.soldOut ? 'disabled' : ''}>장바구니 담기</button>
      </div>
      <div id="add-msg"></div>
    </div>`;
  const btn = document.getElementById('add-btn');
  btn.onclick = async () => {
    if (!session.loggedIn) return goLogin();
    btn.disabled = true;
    const qty = Number(document.getElementById('qty').value);
    const res = await api('POST', '/api/cart', { productId: p.id, qty });
    btn.disabled = false;
    document.getElementById('add-msg').innerHTML = res.ok
      ? `<div class="msg ok" role="status">장바구니에 담았습니다. <a href="#/cart">장바구니 보기</a></div>`
      : msg('error', res.data.error);
  };
}

// ───────── P-04 장바구니 ─────────

async function renderCart(notice) {
  const r = await api('GET', '/api/cart');
  const c = r.data;
  if (c.items.length === 0) {
    app.innerHTML = `<h1>장바구니</h1>${msg('error', notice)}${msg('info', '장바구니가 비어 있습니다')}<p class="muted">${esc(c.freeShippingNotice)}</p>`;
    return;
  }
  const rows = c.items.map((i) => {
    const max = Math.max(i.maxQty, 0);
    const opts = [];
    for (let n = 1; n <= max; n++) opts.push(n);
    if (!opts.includes(i.qty)) opts.push(i.qty);
    return `
      <tr data-product-id="${i.productId}">
        <td><a href="#/products/${i.productId}">${esc(i.name)}</a>
          ${i.shortage ? '<span class="badge shortage">재고 부족</span>' : ''}
          ${i.soldOut ? '<span class="badge soldout">품절</span>' : ''}</td>
        <td class="num">${won(i.price)}</td>
        <td><select class="qty" aria-label="수량" ${i.soldOut ? 'disabled' : ''}>
          ${opts.map((n) => `<option value="${n}" ${n === i.qty ? 'selected' : ''}>${n}</option>`).join('')}
        </select></td>
        <td class="num">${won(i.lineTotal)}</td>
        <td><button type="button" class="remove">삭제</button></td>
      </tr>`;
  }).join('');
  app.innerHTML = `
    <h1>장바구니</h1>
    ${msg('error', notice)}
    <table>
      <thead><tr><th>상품</th><th class="num">가격</th><th>수량</th><th class="num">금액</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="card" style="margin-top:16px">
      <p>상품 합계: <span class="price" id="subtotal">${won(c.subtotal)}</span></p>
      <p class="muted">${esc(c.freeShippingNotice)}</p>
      ${c.hasShortage ? msg('error', '재고 부족 상품이 있어 주문서로 넘어갈 수 없습니다') : ''}
      <button class="primary" id="checkout-btn" type="button" ${c.canCheckout ? '' : 'disabled'}>주문하기</button>
    </div>`;

  app.querySelectorAll('tr[data-product-id]').forEach((tr) => {
    const id = Number(tr.dataset.productId);
    tr.querySelector('.qty').onchange = async (ev) => {
      const res = await api('PATCH', `/api/cart/${id}`, { qty: Number(ev.target.value) });
      await renderCart(res.ok ? undefined : res.data.error);
    };
    tr.querySelector('.remove').onclick = async () => {
      const res = await api('DELETE', `/api/cart/${id}`);
      await renderCart(res.ok ? undefined : res.data.error);
    };
  });
  document.getElementById('checkout-btn').onclick = () => { location.hash = '#/checkout'; };
}

// ───────── P-05 주문서 ─────────

function pointsProvided(v) {
  const t = String(v ?? '').trim();
  return t !== '' && !/^0+$/.test(t);
}

async function renderCheckout() {
  const open = await api('POST', '/api/checkout');
  if (!open.ok) {
    app.innerHTML = `<h1>주문서</h1>${msg('error', open.data.error)}<a href="#/cart">장바구니로</a>`;
    return;
  }
  const st = { token: open.data.token, couponId: null, points: '', quote: open.data, quoteSeq: 0, pending: false, submitting: false };

  app.innerHTML = `
    <h1>주문서</h1>
    <h2>주문 상품</h2>
    <table>
      <thead><tr><th>상품</th><th class="num">가격</th><th class="num">수량</th><th class="num">금액</th></tr></thead>
      <tbody>${open.data.items.map((i) => `<tr><td>${esc(i.name)}</td><td class="num">${won(i.price)}</td><td class="num">${i.qty}</td><td class="num">${won(i.lineTotal)}</td></tr>`).join('')}</tbody>
    </table>
    <div class="card">
      <h2>쿠폰</h2>
      <p class="muted">쿠폰과 포인트 중 하나만 사용할 수 있습니다.</p>
      <div id="coupon-list"></div>
      <div id="coupon-error"></div>
    </div>
    <div class="card">
      <h2>포인트</h2>
      <p class="muted" id="points-info"></p>
      <div class="points-row">
        <input id="points" type="text" inputmode="numeric" placeholder="사용할 포인트" aria-label="사용할 포인트">
        <button type="button" id="points-all">전액 사용</button>
      </div>
      <div id="points-error"></div>
    </div>
    <div class="card">
      <h2>결제 금액</h2>
      <table class="amounts" id="amounts"></table>
      <div id="shipping-notice"></div>
    </div>
    <div id="order-error"></div>
    <button class="primary" id="order-btn" type="button">주문하기</button>`;

  const pointsInput = document.getElementById('points');
  const orderBtn = document.getElementById('order-btn');

  function paint() {
    const q = st.quote;
    const pointsOn = pointsProvided(st.points);
    const couponOn = st.couponId !== null;

    const noneOpt = `<label class="coupon-option"><input type="radio" name="coupon" value="" ${!couponOn ? 'checked' : ''} ${pointsOn ? 'disabled' : ''}> 사용 안 함</label>`;
    document.getElementById('coupon-list').innerHTML = noneOpt + (q.coupons.length === 0 ? '<p class="muted">보유한 쿠폰이 없습니다.</p>' : q.coupons.map((c) => `
      <label class="coupon-option ${c.usable ? '' : 'dim'}" data-coupon-id="${c.id}">
        <input type="radio" name="coupon" value="${c.id}" ${st.couponId === c.id ? 'checked' : ''} ${!c.usable || pointsOn ? 'disabled' : ''}>
        ${esc(c.name)} · ${esc(c.description)} · 최소 주문 ${won(c.minSubtotal)} · ${esc(c.expiresOn)}까지
        ${c.usable ? '' : `<span class="reason">(${esc(c.reason)})</span>`}
      </label>`).join(''));
    document.querySelectorAll('input[name="coupon"]').forEach((el) => {
      el.onchange = () => {
        st.couponId = el.value === '' ? null : Number(el.value);
        requote();
      };
    });
    document.getElementById('coupon-error').innerHTML = q.couponError ? `<div class="inline-error">${esc(q.couponError)}</div>` : '';

    document.getElementById('points-info').textContent = `보유 ${pt(q.heldPoints)} · 사용 한도 ${pt(q.pointLimit)} · ${pt(q.pointMin)} 이상부터 사용`;
    pointsInput.disabled = couponOn;
    document.getElementById('points-all').disabled = couponOn;
    document.getElementById('points-error').innerHTML = q.pointsError ? `<div class="inline-error" role="alert">${esc(q.pointsError)}</div>` : '';

    document.getElementById('amounts').innerHTML = `
      <tr><td>상품 합계</td><td id="amt-subtotal">${won(q.subtotal)}</td></tr>
      <tr><td>쿠폰 할인</td><td id="amt-coupon">-${won(q.couponDiscount)}</td></tr>
      <tr><td>포인트 사용</td><td id="amt-points">-${won(q.pointsUsed)}</td></tr>
      <tr><td>배송비</td><td id="amt-shipping">${won(q.shippingFee)}</td></tr>
      <tr class="total"><td>결제 금액</td><td id="amt-total">${won(q.total)}</td></tr>
      <tr><td>적립 예정 포인트</td><td id="amt-earn">${pt(q.earnPoints)}</td></tr>`;
    document.getElementById('shipping-notice').innerHTML = q.freeShippingRemaining > 0
      ? msg('info', `${Number(q.freeShippingRemaining).toLocaleString('ko-KR')}원 더 담으면 무료 배송`) : '';
    document.getElementById('order-error').innerHTML = q.error ? msg('error', q.error) : '';
    orderBtn.disabled = st.submitting || st.pending || !q.canOrder;
  }

  async function requote() {
    const seq = ++st.quoteSeq;
    st.pending = true;
    paint();
    const r = await api('POST', '/api/checkout/quote', { token: st.token, couponId: st.couponId, points: st.points });
    if (seq !== st.quoteSeq) return;
    st.pending = false;
    if (r.ok) st.quote = r.data;
    else document.getElementById('order-error').innerHTML = msg('error', r.data.error);
    paint();
  }

  pointsInput.oninput = () => {
    st.points = pointsInput.value;
    requote();
  };
  document.getElementById('points-all').onclick = () => {
    pointsInput.value = String(st.quote.maxUsablePoints);
    st.points = pointsInput.value;
    requote();
  };
  orderBtn.onclick = async () => {
    if (st.submitting) return;
    st.submitting = true;
    paint();
    const r = await api('POST', '/api/orders', { token: st.token, couponId: st.couponId, points: st.points });
    if (r.ok) {
      location.hash = `#/complete/${r.data.order.orderNo}`;
      return;
    }
    st.submitting = false;
    paint();
    document.getElementById('order-error').innerHTML = msg('error', r.data.error)
      + (r.data.code === 'CART_CHANGED' || r.data.code === 'STOCK_SHORTAGE' ? '<a href="#/cart">장바구니로</a>' : '');
  };

  paint();
}

// ───────── P-06 주문 완료 ─────────

async function renderComplete(orderNo) {
  const r = await api('GET', `/api/orders/${encodeURIComponent(orderNo || '')}`);
  if (!r.ok) {
    app.innerHTML = msg('error', r.data.error);
    return;
  }
  const o = r.data;
  app.innerHTML = `
    <div class="card">
      <h1>주문이 완료되었습니다</h1>
      <p>주문 번호: <strong id="order-no">${esc(o.orderNo)}</strong></p>
      <p>결제 금액: <strong id="order-total">${won(o.total)}</strong></p>
      <p>적립 예정 포인트: <strong id="order-earn">${pt(o.earnPoints)}</strong></p>
      <p class="muted">적립 예정 포인트는 구매 확정 때 적립됩니다.</p>
      <div class="actions">
        <a href="#/orders/${encodeURIComponent(o.orderNo)}">주문 상세 보기</a>
        <a href="#/products">쇼핑 계속하기</a>
      </div>
    </div>`;
}

// ───────── P-07 주문 내역 ─────────

async function renderOrders() {
  const r = await api('GET', '/api/orders');
  const orders = r.data.orders || [];
  app.innerHTML = `
    <h1>주문 내역</h1>
    ${orders.length === 0 ? msg('info', '주문 내역이 없습니다') : `
    <table>
      <thead><tr><th>주문 번호</th><th>주문일</th><th>상품</th><th class="num">결제 금액</th><th>상태</th></tr></thead>
      <tbody>${orders.map((o) => `
        <tr data-order-no="${esc(o.orderNo)}">
          <td><a href="#/orders/${encodeURIComponent(o.orderNo)}">${esc(o.orderNo)}</a></td>
          <td>${esc(o.orderDate)}</td>
          <td>${esc(o.summaryName)}</td>
          <td class="num">${won(o.total)}</td>
          <td>${esc(o.statusLabel)}</td>
        </tr>`).join('')}</tbody>
    </table>`}`;
}

async function renderOrderDetail(orderNo, notice) {
  const r = await api('GET', `/api/orders/${encodeURIComponent(orderNo)}`);
  if (!r.ok) {
    app.innerHTML = msg('error', r.data.error) + '<a href="#/orders">주문 내역으로</a>';
    return;
  }
  const o = r.data;
  app.innerHTML = `
    <p><a href="#/orders">← 주문 내역</a></p>
    <h1>주문 상세</h1>
    ${notice || ''}
    <div class="card">
      <p>주문 번호: <strong>${esc(o.orderNo)}</strong></p>
      <p>주문 일시: ${esc(o.orderedAt)}</p>
      <p>상태: <strong id="order-status">${esc(o.statusLabel)}</strong></p>
    </div>
    <h2>주문 상품</h2>
    <table>
      <thead><tr><th>상품</th><th class="num">가격</th><th class="num">수량</th><th class="num">금액</th></tr></thead>
      <tbody>${o.items.map((i) => `<tr><td>${esc(i.name)}</td><td class="num">${won(i.price)}</td><td class="num">${i.qty}</td><td class="num">${won(i.lineTotal)}</td></tr>`).join('')}</tbody>
    </table>
    <div class="card" style="margin-top:16px">
      <h2>결제 금액</h2>
      <table class="amounts">
        <tr><td>상품 합계</td><td>${won(o.subtotal)}</td></tr>
        <tr><td>쿠폰 할인${o.coupon ? ` (${esc(o.coupon.name)})` : ''}</td><td>-${won(o.couponDiscount)}</td></tr>
        <tr><td>포인트 사용</td><td>-${won(o.pointsUsed)}</td></tr>
        <tr><td>배송비</td><td>${won(o.shippingFee)}</td></tr>
        <tr class="total"><td>결제 금액</td><td>${won(o.total)}</td></tr>
        <tr><td>${o.status === 'confirmed' ? '적립 포인트' : '적립 예정 포인트'}</td><td>${pt(o.earnPoints)}</td></tr>
      </table>
    </div>
    <div id="cancel-area">${o.canCancel ? '<button type="button" id="cancel-btn">주문 취소</button>' : ''}</div>`;

  if (!o.canCancel) return;
  document.getElementById('cancel-btn').onclick = () => {
    const pv = o.cancelPreview;
    const couponLine = pv.coupon
      ? `${esc(pv.coupon.name)}${pv.coupon.expired ? ' (기간 만료: 보유 목록에 돌아오지만 사용할 수 없습니다)' : ''}`
      : '없음';
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="cancel-title">
          <h2 id="cancel-title">주문을 취소할까요?</h2>
          <p>복원되는 쿠폰: <strong id="restore-coupon">${couponLine}</strong></p>
          <p>복원되는 포인트: <strong id="restore-points">${pt(pv.points)}</strong></p>
          <div class="actions">
            <button type="button" class="primary" id="cancel-confirm">취소하기</button>
            <button type="button" id="cancel-close">닫기</button>
          </div>
        </div>
      </div>`;
    document.getElementById('cancel-close').onclick = () => { modalRoot.innerHTML = ''; };
    const confirmBtn = document.getElementById('cancel-confirm');
    confirmBtn.onclick = async () => {
      if (confirmBtn.disabled) return;
      confirmBtn.disabled = true;
      document.getElementById('cancel-close').disabled = true;
      const res = await api('POST', `/api/orders/${encodeURIComponent(o.orderNo)}/cancel`);
      modalRoot.innerHTML = '';
      await renderOrderDetail(o.orderNo, res.ok ? msg('ok', '주문이 취소되었습니다') : msg('error', res.data.error));
    };
  };
}

// ───────── P-08 내 정보 ─────────

async function renderMe() {
  const r = await api('GET', '/api/me');
  const me = r.data;
  app.innerHTML = `
    <h1>내 정보</h1>
    <div class="card">
      <p>${esc(me.name)} (${esc(me.email)})</p>
      <p>보유 포인트: <strong id="my-points">${pt(me.points)}</strong></p>
    </div>
    <h2>보유 쿠폰</h2>
    ${me.coupons.length === 0 ? msg('info', '보유한 쿠폰이 없습니다') : `
    <table>
      <thead><tr><th>쿠폰</th><th>할인</th><th>최소 주문 금액</th><th>만료일</th><th>상태</th></tr></thead>
      <tbody>${me.coupons.map((c) => `
        <tr class="${c.expired ? 'muted' : ''}">
          <td>${esc(c.name)}</td><td>${esc(c.description)}</td><td>${won(c.minSubtotal)}</td>
          <td>${esc(c.expiresOn)} 23:59:59</td><td>${esc(c.statusLabel)}</td>
        </tr>`).join('')}</tbody>
    </table>`}`;
}
