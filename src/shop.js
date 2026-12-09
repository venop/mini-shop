// 쇼핑몰 업무 규칙. 모든 금액 계산은 여기서 한다.
import { randomUUID } from 'node:crypto';
import * as clock from './clock.js';
import { CATEGORIES, COUPON_TYPES, createInitialState } from './seed.js';

export class ShopError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const MSG = {
  LOGIN_FAILED: '이메일 또는 비밀번호가 올바르지 않습니다',
  LOGIN_EMPTY: '이메일과 비밀번호를 입력해 주세요',
  NO_SEARCH_RESULT: '검색 결과가 없습니다',
  SEARCH_TOO_LONG: '검색어는 최대 30자입니다',
  SOLD_OUT: '품절된 상품입니다',
  CART_OVER: (n) => `담을 수 있는 수량을 넘었습니다 (최대 ${n}개)`,
  CART_KINDS: '장바구니에는 최대 10종류까지 담을 수 있습니다',
  CART_QTY_MIN: '수량은 1개 이상이어야 합니다',
  FREE_SHIPPING_NOTICE: '40,000원 이상 구매 시 무료 배송',
  CART_EMPTY: '장바구니가 비어 있습니다',
  CART_SHORTAGE: '재고 부족 상품이 있어 주문서로 넘어갈 수 없습니다',
  STOCK_SHORTAGE: '재고가 부족합니다',
  CART_CHANGED: '장바구니가 변경되었습니다. 다시 확인해 주세요',
  COUPON_FAIL: (reason) => `쿠폰을 사용할 수 없습니다 (${reason})`,
  POINT_FAIL: (reason) => `포인트를 사용할 수 없습니다 (${reason})`,
  POINT_MIN: '최소 1,000P',
  POINT_OVER_HELD: '보유 포인트 초과',
  POINT_OVER_LIMIT: '사용 한도 초과',
  COUPON_EXPIRED: '기간 만료',
  COUPON_MIN: '최소 주문 금액 미달',
  COUPON_NOT_OWNED: '보유하지 않은 쿠폰',
  CHECKOUT_NOT_FOUND: '주문서 정보가 없습니다. 장바구니에서 다시 주문해 주세요',
  ORDER_NOT_FOUND: '주문을 찾을 수 없습니다',
  CANCEL_ALREADY: '이미 취소된 주문입니다',
  CANCEL_CONFIRMED: '구매 확정된 주문은 취소할 수 없습니다',
  PRODUCT_NOT_FOUND: '상품을 찾을 수 없습니다',
  INVALID_QTY: '수량을 확인해 주세요',
};

export const LIMITS = {
  MAX_QTY_PER_ITEM: 10,
  MAX_KINDS: 10,
  SEARCH_MAX: 30,
  FREE_SHIPPING_MIN: 30000,
  SHIPPING_FEE: 3000,
  POINT_MIN: 1000,
  POINT_LIMIT_PERCENT: 50,
  EARN_PERCENT: 1,
  CONFIRM_AFTER_MS: 168 * 60 * 60 * 1000,
};

export const SHIPPING = { FREE_MIN: 40000, FEE: 3000 };

const STATUS_LABEL = { paid: '결제 완료', confirmed: '구매 확정', cancelled: '취소됨' };

let state = createInitialState();

export function reset() {
  state = createInitialState();
}

export function getState() {
  return state;
}

// ───────── 계정 ─────────

export function login(email, password) {
  if (typeof email !== 'string' || typeof password !== 'string' || email.trim() === '' || password.trim() === '') {
    throw new ShopError(400, MSG.LOGIN_EMPTY, 'LOGIN_EMPTY');
  }
  const user = state.users.find((u) => u.email === email && u.password === password);
  if (!user) throw new ShopError(401, MSG.LOGIN_FAILED, 'LOGIN_FAILED');
  return user.id;
}

function getUser(userId) {
  const user = state.users.find((u) => u.id === userId);
  if (!user) throw new ShopError(401, '로그인이 필요합니다', 'LOGIN_REQUIRED');
  return user;
}

export function findUserByEmail(email) {
  return state.users.find((u) => u.email === email) || null;
}

export function userExists(userId) {
  return state.users.some((u) => u.id === userId);
}

// ───────── 상품 ─────────

function getProduct(productId) {
  const p = state.products.find((x) => x.id === productId);
  if (!p) throw new ShopError(404, MSG.PRODUCT_NOT_FOUND, 'PRODUCT_NOT_FOUND');
  return p;
}

function itemCap(product) {
  return Math.min(LIMITS.MAX_QTY_PER_ITEM, product.stock);
}

function productView(p) {
  return {
    id: p.id,
    name: p.name,
    category: p.category,
    price: p.price,
    stock: p.stock,
    soldOut: p.stock === 0,
    maxQty: itemCap(p),
  };
}

const SORTS = ['registered', 'price_asc', 'price_desc', 'name'];
const nameCollator = new Intl.Collator('ko', { sensitivity: 'accent' });

export function listProducts({ category, q, sort } = {}) {
  const sortKey = sort || 'registered';
  if (!SORTS.includes(sortKey)) throw new ShopError(400, '정렬 기준을 확인해 주세요', 'INVALID_SORT');
  if (category && !CATEGORIES.includes(category)) throw new ShopError(400, '카테고리를 확인해 주세요', 'INVALID_CATEGORY');

  const keyword = typeof q === 'string' ? q.trim() : '';
  if (keyword.length > LIMITS.SEARCH_MAX) throw new ShopError(400, MSG.SEARCH_TOO_LONG, 'SEARCH_TOO_LONG');

  let items = state.products.slice();
  if (category) items = items.filter((p) => p.category === category);
  if (keyword) {
    const k = keyword.toLowerCase();
    items = items.filter((p) => p.name.toLowerCase().includes(k));
  }

  const byId = (a, b) => a.id - b.id;
  const comparators = {
    registered: byId,
    price_asc: (a, b) => a.price - b.price || byId(a, b),
    price_desc: (a, b) => b.price - a.price || byId(a, b),
    name: (a, b) => nameCollator.compare(a.name, b.name) || byId(a, b),
  };
  items.sort(comparators[sortKey]);

  return {
    query: { category: category || '', q: keyword, sort: sortKey },
    categories: CATEGORIES,
    items: items.map(productView),
    message: items.length === 0 ? MSG.NO_SEARCH_RESULT : null,
  };
}

export function getProductDetail(productId) {
  return productView(getProduct(productId));
}

// ───────── 장바구니 ─────────

function cartOf(userId) {
  if (!state.carts.has(userId)) state.carts.set(userId, []);
  return state.carts.get(userId);
}

function parseQty(value) {
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new ShopError(400, MSG.INVALID_QTY, 'INVALID_QTY');
  return value;
}

export function addToCart(userId, productId, qtyInput) {
  getUser(userId);
  const product = getProduct(productId);
  const qty = parseQty(qtyInput);
  if (qty < 1) throw new ShopError(400, MSG.CART_QTY_MIN, 'CART_QTY_MIN');
  if (product.stock === 0) throw new ShopError(409, MSG.SOLD_OUT, 'SOLD_OUT');

  const cart = cartOf(userId);
  const line = cart.find((l) => l.productId === productId);
  if (!line && cart.length >= LIMITS.MAX_KINDS) throw new ShopError(409, MSG.CART_KINDS, 'CART_KINDS');

  const cap = itemCap(product);
  const nextQty = (line ? line.qty : 0) + qty;
  if (nextQty > cap) throw new ShopError(409, MSG.CART_OVER(cap), 'CART_OVER');

  if (line) line.qty = nextQty;
  else cart.push({ productId, qty: nextQty });
  return getCart(userId);
}

export function updateCartQty(userId, productId, qtyInput) {
  getUser(userId);
  const cart = cartOf(userId);
  const line = cart.find((l) => l.productId === productId);
  if (!line) throw new ShopError(404, '장바구니에 없는 상품입니다', 'NOT_IN_CART');
  const qty = parseQty(qtyInput);
  if (qty < 1) throw new ShopError(400, MSG.CART_QTY_MIN, 'CART_QTY_MIN');
  const product = getProduct(productId);
  if (product.stock === 0) throw new ShopError(409, MSG.SOLD_OUT, 'SOLD_OUT');
  const cap = itemCap(product);
  if (qty > cap) throw new ShopError(409, MSG.CART_OVER(cap), 'CART_OVER');
  line.qty = qty;
  return getCart(userId);
}

export function removeFromCart(userId, productId) {
  getUser(userId);
  const cart = cartOf(userId);
  const idx = cart.findIndex((l) => l.productId === productId);
  if (idx === -1) throw new ShopError(404, '장바구니에 없는 상품입니다', 'NOT_IN_CART');
  cart.splice(idx, 1);
  return getCart(userId);
}

export function getCart(userId) {
  getUser(userId);
  const items = cartOf(userId).map((l) => {
    const p = getProduct(l.productId);
    return {
      productId: p.id,
      name: p.name,
      price: p.price,
      qty: l.qty,
      lineTotal: p.price * l.qty,
      stock: p.stock,
      soldOut: p.stock === 0,
      maxQty: itemCap(p),
      shortage: l.qty > p.stock,
    };
  });
  const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
  const hasShortage = items.some((i) => i.shortage);
  return {
    items,
    kinds: items.length,
    subtotal,
    hasShortage,
    freeShippingNotice: MSG.FREE_SHIPPING_NOTICE,
    canCheckout: items.length > 0 && !hasShortage,
  };
}

// ───────── 할인 계산 ─────────

export function couponExpired(coupon, nowMs = clock.now()) {
  return nowMs >= clock.kstNextDayStartMs(coupon.expiresOn);
}

export function evaluateCoupon(coupon, subtotal, nowMs = clock.now()) {
  const def = COUPON_TYPES[coupon.type];
  if (couponExpired(coupon, nowMs)) return { usable: false, reason: MSG.COUPON_EXPIRED, discount: 0 };
  if (subtotal < def.minSubtotal) return { usable: false, reason: MSG.COUPON_MIN, discount: 0 };
  let discount;
  if (coupon.type === 'fixed') discount = def.amount;
  else discount = Math.min(Math.floor((subtotal * def.percent) / 100), def.maxDiscount);
  return { usable: true, reason: null, discount };
}

// 포인트 사용 한도. 쿠폰이 먼저 적용되므로 쿠폰 할인 후 금액을 기준으로 한다.
export function pointLimit(subtotal, couponDiscount = 0) {
  const pct = LIMITS.POINT_LIMIT_PERCENT;
  return Math.floor((subtotal * pct) / 100) - Math.floor((couponDiscount * pct) / 100);
}

// 입력값이 비었거나 0이면 사용하지 않는 것으로 본다.
export function isPointsProvided(raw) {
  if (raw === null || raw === undefined) return false;
  if (typeof raw === 'number') return raw !== 0;
  if (typeof raw === 'string') {
    const t = raw.trim();
    return t !== '' && !/^0+$/.test(t);
  }
  return true;
}

function parsePoints(raw) {
  if (typeof raw === 'number') return Number.isInteger(raw) && raw > 0 ? raw : NaN;
  if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) return Number(raw.trim());
  return NaN;
}

// limit: 이 주문에 쓸 수 있는 포인트 한도(pointLimit 결과)
export function validatePoints(raw, held, limit) {
  if (!isPointsProvided(raw)) return { points: 0, error: null };
  const n = parsePoints(raw);
  if (Number.isNaN(n) || n < LIMITS.POINT_MIN) return { points: 0, error: MSG.POINT_MIN };
  if (n > limit) return { points: 0, error: MSG.POINT_OVER_LIMIT };
  if (n > held) return { points: 0, error: MSG.POINT_OVER_HELD };
  return { points: n, error: null };
}

export function shippingFeeFor(subtotal) {
  return subtotal >= SHIPPING.FREE_MIN ? 0 : SHIPPING.FEE;
}

function earnFor(amount) {
  return Math.floor((amount * LIMITS.EARN_PERCENT) / 100);
}

// 적용 순서: 쿠폰 → 포인트. 배송비 기준은 할인 전 상품 합계다.
export function computeAmounts(subtotal, couponDiscount, pointsUsed) {
  const shippingFee = shippingFeeFor(subtotal);
  const afterCoupon = subtotal - couponDiscount;
  return {
    subtotal,
    couponDiscount,
    pointsUsed,
    shippingFee,
    total: afterCoupon - pointsUsed + shippingFee,
    earnPoints: earnFor(afterCoupon) - earnFor(pointsUsed),
    freeShippingRemaining: Math.max(0, LIMITS.FREE_SHIPPING_MIN - subtotal),
  };
}

function couponView(c, extra = {}) {
  const def = COUPON_TYPES[c.type];
  return { id: c.id, type: c.type, name: def.name, description: def.description, minSubtotal: def.minSubtotal, expiresOn: c.expiresOn, ...extra };
}

function heldCoupons(userId) {
  return state.coupons.filter((c) => c.userId === userId && c.usedOrderNo === null);
}

// ───────── 주문서 ─────────

function cartSnapshot(userId) {
  return cartOf(userId).map((l) => ({ productId: l.productId, qty: l.qty }));
}

function sameComposition(a, b) {
  if (a.length !== b.length) return false;
  const m = new Map(a.map((l) => [l.productId, l.qty]));
  return b.every((l) => m.get(l.productId) === l.qty);
}

export function openCheckout(userId) {
  const cart = getCart(userId);
  if (cart.items.length === 0) throw new ShopError(409, MSG.CART_EMPTY, 'CART_EMPTY');
  if (cart.hasShortage) throw new ShopError(409, MSG.CART_SHORTAGE, 'CART_SHORTAGE');
  const token = randomUUID();
  state.checkouts.set(token, { userId, snapshot: cartSnapshot(userId), orderNo: null });
  return { token, ...quote(userId, token, {}) };
}

function getCheckout(userId, token) {
  const co = typeof token === 'string' ? state.checkouts.get(token) : undefined;
  if (!co || co.userId !== userId) throw new ShopError(400, MSG.CHECKOUT_NOT_FOUND, 'CHECKOUT_NOT_FOUND');
  return co;
}

function normalizeCouponId(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
}

export function quote(userId, token, { couponId, points } = {}) {
  const user = getUser(userId);
  const co = getCheckout(userId, token);
  const items = co.snapshot.map((l) => {
    const p = getProduct(l.productId);
    return { productId: p.id, name: p.name, price: p.price, qty: l.qty, lineTotal: p.price * l.qty };
  });
  const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
  const nowMs = clock.now();

  const coupons = heldCoupons(userId).map((c) => couponView(c, evaluateCoupon(c, subtotal, nowMs)));

  const cid = normalizeCouponId(couponId);
  let couponDiscount = 0;
  let couponError = null;

  // 1) 쿠폰
  if (cid !== null) {
    const c = coupons.find((x) => x.id === cid);
    if (!c) couponError = MSG.COUPON_NOT_OWNED;
    else if (!c.usable) couponError = c.reason;
    else couponDiscount = c.discount;
  }

  // 2) 포인트: 한도는 쿠폰 할인 후 금액 기준
  const limit = pointLimit(subtotal, couponDiscount);
  const pv = validatePoints(points, user.points, limit);

  const amounts = computeAmounts(subtotal, couponDiscount, pv.points);
  return {
    items,
    coupons,
    selectedCouponId: cid !== null && !Number.isNaN(cid) ? cid : null,
    heldPoints: user.points,
    pointLimit: limit,
    maxUsablePoints: Math.min(user.points, limit),
    pointMin: LIMITS.POINT_MIN,
    ...amounts,
    couponError,
    pointsError: pv.error,
    canOrder: !couponError && !pv.error,
  };
}

// ───────── 주문 ─────────

function nextOrderNo(nowMs) {
  const date = clock.kstParts(nowMs).date.replaceAll('-', '');
  const n = (state.orderNoCounters.get(date) || 0) + 1;
  state.orderNoCounters.set(date, n);
  return `ORD-${date}-${String(n).padStart(4, '0')}`;
}

export function placeOrder(userId, { token, couponId, points } = {}) {
  const user = getUser(userId);
  const co = getCheckout(userId, token);
  if (co.orderNo) return { order: orderDetail(userId, co.orderNo), duplicate: true };

  const cid = normalizeCouponId(couponId);

  // 1) 장바구니 변경
  const current = cartSnapshot(userId);
  if (!sameComposition(co.snapshot, current)) throw new ShopError(409, MSG.CART_CHANGED, 'CART_CHANGED');

  // 2) 재고
  const lines = current.map((l) => ({ ...l, product: getProduct(l.productId) }));
  if (lines.some((l) => l.qty > l.product.stock)) throw new ShopError(409, MSG.STOCK_SHORTAGE, 'STOCK_SHORTAGE');

  const subtotal = lines.reduce((s, l) => s + l.product.price * l.qty, 0);
  const nowMs = clock.now();

  // 3) 쿠폰
  let coupon = null;
  let couponDiscount = 0;
  if (cid !== null) {
    coupon = heldCoupons(userId).find((c) => c.id === cid) || null;
    if (!coupon) throw new ShopError(400, MSG.COUPON_FAIL(MSG.COUPON_NOT_OWNED), 'COUPON_INVALID');
    const ev = evaluateCoupon(coupon, subtotal, nowMs);
    if (!ev.usable) throw new ShopError(400, MSG.COUPON_FAIL(ev.reason), 'COUPON_INVALID');
    couponDiscount = ev.discount;
  }

  // 4) 포인트
  const pv = validatePoints(points, user.points, pointLimit(subtotal));
  if (pv.error) throw new ShopError(400, MSG.POINT_FAIL(pv.error), 'POINTS_INVALID');

  // 반영
  const amounts = computeAmounts(subtotal, couponDiscount, pv.points);
  const orderNo = nextOrderNo(nowMs);
  for (const l of lines) l.product.stock -= l.qty;
  if (coupon) coupon.usedOrderNo = orderNo;
  user.points -= pv.points;
  state.carts.set(userId, []);
  co.orderNo = orderNo;

  state.orders.push({
    orderNo,
    seq: ++state.orderSeq,
    userId,
    createdAt: nowMs,
    items: lines.map((l) => ({ productId: l.product.id, name: l.product.name, price: l.product.price, qty: l.qty, lineTotal: l.product.price * l.qty })),
    coupon: coupon ? { id: coupon.id, type: coupon.type, name: COUPON_TYPES[coupon.type].name } : null,
    subtotal: amounts.subtotal,
    couponDiscount: amounts.couponDiscount,
    pointsUsed: amounts.pointsUsed,
    shippingFee: amounts.shippingFee,
    total: amounts.total,
    earnPoints: amounts.earnPoints,
    status: 'paid',
    confirmedAt: null,
    cancelledAt: null,
  });

  return { order: orderDetail(userId, orderNo), duplicate: false };
}

// 주문 시각에서 168시간이 지난 결제 완료 주문을 구매 확정하고 적립 포인트를 더한다.
export function settleOrders(nowMs = clock.now()) {
  for (const o of state.orders) {
    if (o.status === 'paid' && nowMs - o.createdAt >= LIMITS.CONFIRM_AFTER_MS) {
      o.status = 'confirmed';
      o.confirmedAt = o.createdAt + LIMITS.CONFIRM_AFTER_MS;
      const user = state.users.find((u) => u.id === o.userId);
      if (user) user.points += o.earnPoints;
    }
  }
}

function findOrder(userId, orderNo) {
  const o = state.orders.find((x) => x.orderNo === orderNo && x.userId === userId);
  if (!o) throw new ShopError(404, MSG.ORDER_NOT_FOUND, 'ORDER_NOT_FOUND');
  return o;
}

function summaryName(o) {
  const first = o.items[0].name;
  return o.items.length > 1 ? `${first} 외 ${o.items.length - 1}건` : first;
}

export function listOrders(userId) {
  getUser(userId);
  return state.orders
    .filter((o) => o.userId === userId)
    .sort((a, b) => b.createdAt - a.createdAt || b.seq - a.seq)
    .map((o) => ({
      orderNo: o.orderNo,
      orderedAt: clock.kstDateTime(o.createdAt),
      orderDate: clock.kstParts(o.createdAt).date,
      summaryName: summaryName(o),
      total: o.total,
      status: o.status,
      statusLabel: STATUS_LABEL[o.status],
    }));
}

export function orderDetail(userId, orderNo) {
  const o = findOrder(userId, orderNo);
  const canCancel = o.status === 'paid';
  let couponRestore = null;
  if (o.coupon) {
    const c = state.coupons.find((x) => x.id === o.coupon.id);
    couponRestore = { id: o.coupon.id, name: o.coupon.name, expiresOn: c ? c.expiresOn : null, expired: c ? couponExpired(c) : false };
  }
  return {
    orderNo: o.orderNo,
    orderedAt: clock.kstDateTime(o.createdAt),
    status: o.status,
    statusLabel: STATUS_LABEL[o.status],
    items: o.items.map((i) => ({ ...i })),
    coupon: o.coupon ? { ...o.coupon } : null,
    subtotal: o.subtotal,
    couponDiscount: o.couponDiscount,
    pointsUsed: o.pointsUsed,
    shippingFee: o.shippingFee,
    total: o.total,
    earnPoints: o.earnPoints,
    confirmedAt: o.confirmedAt === null ? null : clock.kstDateTime(o.confirmedAt),
    cancelledAt: o.cancelledAt === null ? null : clock.kstDateTime(o.cancelledAt),
    canCancel,
    cancelPreview: canCancel ? { coupon: couponRestore, points: o.pointsUsed } : null,
  };
}

// 주문에 쓴 쿠폰과 포인트를 되돌린다.
function restoreDiscounts(o, user) {
  if (o.coupon) {
    const c = state.coupons.find((x) => x.id === o.coupon.id);
    if (c) c.usedOrderNo = null;
    return;
  }
  user.points += o.pointsUsed;
}

export function cancelOrder(userId, orderNo) {
  const o = findOrder(userId, orderNo);
  if (o.status === 'cancelled') throw new ShopError(409, MSG.CANCEL_ALREADY, 'CANCEL_ALREADY');
  if (o.status === 'confirmed') throw new ShopError(409, MSG.CANCEL_CONFIRMED, 'CANCEL_CONFIRMED');

  for (const i of o.items) {
    const p = state.products.find((x) => x.id === i.productId);
    if (p) p.stock += i.qty;
  }
  restoreDiscounts(o, getUser(userId));
  o.status = 'cancelled';
  o.cancelledAt = clock.now();
  return orderDetail(userId, orderNo);
}

// ───────── 내 정보 ─────────

export function getMe(userId) {
  const user = getUser(userId);
  const nowMs = clock.now();
  return {
    email: user.email,
    name: user.name,
    points: user.points,
    coupons: heldCoupons(userId).map((c) => {
      const expired = couponExpired(c, nowMs);
      return couponView(c, { expired, statusLabel: expired ? MSG.COUPON_EXPIRED : '사용 가능' });
    }),
  };
}

// ───────── 테스트 지원 ─────────

export function testSetStock(productId, stock) {
  const p = getProduct(productId);
  p.stock = stock;
  return productView(p);
}

export function testSetPrice(productId, price) {
  const p = getProduct(productId);
  p.price = price;
  return productView(p);
}

export function testSetPoints(email, points) {
  const user = findUserByEmail(email);
  if (!user) throw new ShopError(404, '계정을 찾을 수 없습니다', 'USER_NOT_FOUND');
  user.points = points;
  return { email: user.email, points: user.points };
}

export function testGrantCoupon(email, type, expiresOn) {
  const user = findUserByEmail(email);
  if (!user) throw new ShopError(404, '계정을 찾을 수 없습니다', 'USER_NOT_FOUND');
  const c = { id: state.nextCouponId++, userId: user.id, type, expiresOn, usedOrderNo: null };
  state.coupons.push(c);
  return { email: user.email, coupon: couponView(c, { expired: couponExpired(c) }) };
}
