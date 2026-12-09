# mini-shop v2 변경 요약

기준 문서: `docs/spec/v2-changes.md`(v2 기획 변경). 적지 않은 규칙은 `docs/spec/v1.md`(v1.1)를 따른다. 실행 방법, 계정, 초기 데이터, 테스트 지원 API(`/test/*`)는 v1과 같다(`docs/release/v1-run.md`).

## 1. 릴리즈 노트

**mini-shop v2**

- 쿠폰과 포인트를 한 주문에 함께 쓸 수 있습니다. 쿠폰이 먼저 적용되고, 남은 금액에 포인트를 쓸 수 있습니다.
- 포인트 사용 한도는 쿠폰 할인 후 금액의 50%입니다.
- 무료 배송 기준이 30,000원 이상에서 40,000원 이상으로 바뀝니다. 기준 금액은 지금처럼 쿠폰·포인트를 빼기 전 상품 합계입니다.
- 문서: 빌더 메모(v1-notes.md)의 이름순 정렬 설명 오류(B-01)를 고칩니다. 동작은 바뀌지 않습니다.

## 2. 바뀐 화면

| ID | 화면 | 바뀐 내용 |
| --- | --- | --- |
| P-04 | 장바구니 | 무료 배송 안내 문구를 "40,000원 이상 구매 시 무료 배송"으로 바꿨다 |
| P-05 | 주문서 | 쿠폰 선택과 포인트 입력을 함께 할 수 있다. 쿠폰을 고르면 포인트 입력칸·"전액 사용" 버튼을, 포인트를 입력하면 쿠폰 선택을 비활성화하던 처리를 없앴다. 쿠폰 영역 안내 문구를 "쿠폰과 포인트를 함께 쓸 수 있습니다. 쿠폰이 먼저 적용되고, 남은 금액에 포인트를 쓸 수 있습니다."로 바꿨다. 쿠폰을 고르거나 바꾸면 입력한 포인트를 그대로 둔 채 다시 계산한다. 포인트 사용 한도, 배송비, 결제 금액, 적립 예정 포인트, 무료 배송 안내는 지금처럼 서버가 준 값을 표시한다 |
| P-06 | 주문 완료 | 쿠폰과 포인트를 함께 쓴 주문의 결제 금액과 적립 예정 포인트를 표시한다(화면 코드 변경 없음) |
| P-07 | 주문 내역·주문 상세·취소 확인창 | 쿠폰과 포인트를 함께 쓴 주문의 금액 항목과 복원되는 쿠폰·포인트를 표시한다(화면 코드 변경 없음) |
| P-08 | 내 정보 | 쿠폰과 포인트를 함께 쓴 주문을 하거나 취소한 뒤의 보유 포인트와 보유 쿠폰을 보여 준다(화면 코드 변경 없음) |

## 3. 바뀐 API

| API | 바뀐 내용 |
| --- | --- |
| `GET /api/cart` 및 장바구니를 돌려주는 API(`POST /api/cart`, `PATCH`/`DELETE /api/cart/{id}`) | `freeShippingNotice`가 "40,000원 이상 구매 시 무료 배송"이다 |
| `POST /api/checkout` | 금액 항목(`shippingFee`, `total`, `earnPoints`, `freeShippingRemaining`)을 바뀐 `computeAmounts`로 계산한다 |
| `POST /api/checkout/quote` | `couponId`와 `points`를 함께 받아 쿠폰 → 포인트 순서로 계산한다. `pointLimit`·`maxUsablePoints`는 `pointLimit(상품 합계, 쿠폰 할인)`으로 구한다. 둘 다 오면 내던 오류와 응답의 `error` 필드를 없앴다. `canOrder`는 `couponError`와 `pointsError`가 모두 없을 때 `true`다 |
| `POST /api/orders` | 쿠폰과 포인트를 함께 보낸 요청을 "쿠폰과 포인트는 함께 사용할 수 없습니다"(`BOTH_DISCOUNTS`)로 거절하던 검사를 없앴다. 재확인 순서는 장바구니 변경 → 재고 → 쿠폰 → 포인트이며, 쿠폰이 실패하면 쿠폰 오류만 응답한다. 주문에 쿠폰 할인과 포인트 사용이 함께 기록된다 |
| `GET /api/orders`, `GET /api/orders/{주문번호}` | 응답 형식은 같다. 쿠폰과 포인트를 함께 쓴 주문은 `coupon`, `couponDiscount`, `pointsUsed`, `cancelPreview.coupon`, `cancelPreview.points`가 함께 채워진다 |
| `POST /api/orders/{주문번호}/cancel` | 쿠폰·포인트 복원 처리를 `restoreDiscounts` 함수로 옮겼다 |

`/test/*` API와 그 요청·응답 형식은 바뀌지 않았다.

## 4. 바뀐 파일과 함수

### `src/shop.js`

| 이름 | 종류 | 바뀐 내용 |
| --- | --- | --- |
| `MSG.FREE_SHIPPING_NOTICE` | 상수 | 문구를 "40,000원 이상 구매 시 무료 배송"으로 바꿨다 |
| `MSG.BOTH_DISCOUNTS` | 상수 | 삭제했다(B-06 삭제) |
| `SHIPPING` | 상수(신규) | 무료 배송 기준 40,000원과 배송비 3,000원 |
| `pointLimit(subtotal, couponDiscount = 0)` | 함수 | 쿠폰 할인 후 금액 기준 한도를 계산하도록 쿠폰 할인 인자를 추가했다 |
| `parsePoints(raw)` | 함수(신규) | 포인트 입력값을 숫자로 해석하는 부분을 `validatePoints`에서 분리했다 |
| `validatePoints(raw, held, limit)` | 함수 | 세 번째 인자를 상품 합계 대신 포인트 한도(`pointLimit` 결과)로 받도록 바꿨다 |
| `shippingFeeFor(subtotal)` | 함수(신규) | `SHIPPING` 기준으로 배송비를 계산한다 |
| `earnFor(amount)` | 함수(신규) | 금액의 1%(버림)를 계산한다 |
| `computeAmounts(subtotal, couponDiscount, pointsUsed)` | 함수 | 배송비를 `shippingFeeFor`로 계산하고, 결제 금액과 적립 예정 포인트를 쿠폰 → 포인트 순서로 계산하도록 바꿨다 |
| `quote(userId, token, { couponId, points })` | 함수 | 쿠폰과 포인트 동시 사용 거절을 없애고, 쿠폰을 먼저 평가한 뒤 쿠폰 할인 후 한도로 포인트를 확인한다. `error` 필드를 없앴다 |
| `placeOrder(userId, { token, couponId, points })` | 함수 | 쿠폰과 포인트 동시 사용 거절을 없앴다. 포인트 확인에 `pointLimit`으로 구한 한도를 넘긴다 |
| `restoreDiscounts(o, user)` | 함수(신규) | 주문에 쓴 쿠폰과 포인트를 되돌린다. `cancelOrder`에서 분리했다 |
| `cancelOrder(userId, orderNo)` | 함수 | 쿠폰·포인트 복원을 `restoreDiscounts`로 처리한다 |

### `public/app.js`

| 이름 | 바뀐 내용 |
| --- | --- |
| `renderCheckout()` | 쿠폰 안내 문구 변경. `paint()`에서 쿠폰 선택지와 포인트 입력칸·"전액 사용" 버튼을 서로 비활성화하던 처리와 `q.error` 표시를 없앴다 |
| `pointsProvided()` | 위 비활성화 처리에만 쓰여 삭제했다 |

### 개발자 테스트와 점검 스크립트

| 파일 | 바뀐 내용 |
| --- | --- |
| `test/cart.test.js` | SPEC-CART-05 안내 문구 기대값을 40,000원으로 바꿨다 |
| `test/discount.test.js` | B-06 거절 테스트를 v2 동시 사용 테스트로 바꿨다. v2 한도·쿠폰 변경·B-08·적립 테스트와 3장 계산 예시 1~5 테스트를 추가했다. SPEC-SHP-01·02 테스트를 40,000원 기준으로 바꿨다 |
| `test/order.test.js` | SPEC-ORD-01 금액 기대값을 v2 배송비 기준으로 바꾸고 쿠폰·포인트 동시 사용 계산을 추가했다. 쿠폰·포인트를 함께 쓴 주문의 취소 테스트(SPEC-CNL-02·04)를 추가했다 |
| `scripts/ui-smoke.mjs` | 주문서 흐름을 v2(쿠폰과 포인트 함께 입력, 40,000원 기준)에 맞췄다 |

### 문서

| 파일 | 바뀐 내용 |
| --- | --- |
| `docs/spec/v2-changes.md` | v2 기획 변경 문서(추가) |
| `docs/spec/v1.md` | 9장에 QT-07 결정을 추가했다 |
| `docs/release/v1-notes.md` | 이름순 정렬 설명을 "한글이 영문보다 앞(QT-07)"으로 고쳤다(B-01) |
| `docs/release/v2-changes.md` | 이 문서(추가) |
