// 초기 데이터
export const CATEGORIES = ['의류', '잡화', '생활'];

export const COUPON_TYPES = {
  fixed: { name: '정액 쿠폰', description: '3,000원 할인', minSubtotal: 20000, amount: 3000 },
  rate: { name: '정률 쿠폰', description: '10% 할인 (최대 5,000원)', minSubtotal: 30000, percent: 10, maxDiscount: 5000 },
};

// id 순서가 등록순이다.
const PRODUCTS = [
  ['베이직 반팔 티셔츠', '의류', 12000, 50],
  ['Denim Jacket', '의류', 45000, 20],
  ['린넨 셔츠', '의류', 29000, 15],
  ['와이드 슬랙스', '의류', 32000, 0],
  ['후드 집업', '의류', 39000, 12],
  ['Wool Socks', '의류', 5000, 100],
  ['캔버스 토트백', '잡화', 18000, 30],
  ['가죽 카드지갑', '잡화', 25000, 1],
  ['Leather Belt', '잡화', 22000, 25],
  ['볼캡', '잡화', 15000, 40],
  ['Silver Ring', '잡화', 50000, 8],
  ['장우산', '잡화', 9000, 60],
  ['머그컵', '생활', 8000, 80],
  ['Scented Candle', '생활', 15000, 35],
  ['극세사 수건', '생활', 1000, 200],
  ['텀블러', '생활', 19000, 45],
  ['Desk Lamp', '생활', 35000, 10],
  ['쿠션 커버', '생활', 11000, 50],
  ['유리 밀폐용기 세트', '생활', 26000, 20],
  ['미니 가습기', '생활', 31000, 15],
];

export const INITIAL_COUPON_EXPIRES_ON = '2027-12-31';

function env(name, fallback) {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
}

export function accountConfig() {
  return [
    { id: 1, key: 'normal', name: '일반 회원', email: env('ACCOUNT_NORMAL_EMAIL', 'normal@minishop.test'), password: env('ACCOUNT_NORMAL_PASSWORD', 'normal1234'), points: 5000, coupons: ['fixed', 'rate'] },
    { id: 2, key: 'rich', name: '포인트 많은 회원', email: env('ACCOUNT_RICH_EMAIL', 'rich@minishop.test'), password: env('ACCOUNT_RICH_PASSWORD', 'rich1234'), points: 50000, coupons: [] },
    { id: 3, key: 'new', name: '신규 회원', email: env('ACCOUNT_NEW_EMAIL', 'new@minishop.test'), password: env('ACCOUNT_NEW_PASSWORD', 'new1234'), points: 0, coupons: [] },
  ];
}

export function createInitialState() {
  const users = [];
  const coupons = [];
  let nextCouponId = 1;
  for (const a of accountConfig()) {
    users.push({ id: a.id, email: a.email, password: a.password, name: a.name, points: a.points });
    for (const type of a.coupons) {
      coupons.push({ id: nextCouponId++, userId: a.id, type, expiresOn: INITIAL_COUPON_EXPIRES_ON, usedOrderNo: null });
    }
  }
  const products = PRODUCTS.map(([name, category, price, stock], i) => ({ id: i + 1, name, category, price, stock }));
  return {
    users,
    products,
    coupons,
    nextCouponId,
    carts: new Map(), // userId -> [{ productId, qty }] (담은 순서)
    orders: [],
    orderSeq: 0,
    orderNoCounters: new Map(), // KST 날짜 -> 마지막 번호
    checkouts: new Map(), // token -> { userId, snapshot, orderNo }
  };
}
