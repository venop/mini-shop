# mini-shop v1 실행 안내

이 문서만 보고 서버를 띄우고 테스트할 수 있도록 정리했다. 기능 규칙은 `docs/spec/v1.md`를 따른다.

## 1. 준비

- Node.js 22.9 이상 (개발 확인 버전: v26.13.1)
- 외부 패키지가 없어서 `npm install`은 하지 않아도 된다. 해도 문제없다.
- 데이터는 메모리에 둔다. **서버를 다시 시작하면 모든 데이터가 초기 상태로 돌아간다.**

## 2. 설치·실행

```bash
cd mini-shop
cp .env.example .env      # Windows PowerShell: Copy-Item .env.example .env
npm start
```

- 실행되면 콘솔에 `mini-shop v1 실행 중: http://localhost:3000`과 `테스트 지원 API(/test/*): 켜짐|꺼짐`이 출력된다.
- 브라우저로 `http://localhost:3000` 에 접속한다.
- 끄려면 콘솔에서 `Ctrl+C`를 누른다.

### 포트

- 기본 포트는 **3000**이다.
- `.env`의 `PORT` 값으로 바꾼다. 실행할 때 환경 변수로 줄 수도 있다.

### TEST_MODE 켜는 법

`/test/*` API는 `TEST_MODE=1`일 때만 켜진다. 값이 없거나 다른 값이면 꺼지고, 꺼져 있을 때 `/test/*`를 호출하면 `404`가 응답된다.

| 방법 | 명령 |
| --- | --- |
| `.env` 사용 (권장) | `.env`에 `TEST_MODE=1`을 두고 `npm start`. `.env.example`을 복사하면 이미 켜져 있다 |
| bash / Git Bash | `TEST_MODE=1 npm start` |
| PowerShell | `$env:TEST_MODE="1"; npm start` |
| cmd | `set "TEST_MODE=1" && npm start` (따옴표가 없으면 값 뒤에 공백이 붙어 켜지지 않는다) |

실행할 때 준 환경 변수가 `.env`보다 우선한다.

## 3. 계정

| 구분 | 이메일 | 비밀번호 | 보유 포인트 | 보유 쿠폰 |
| --- | --- | --- | --- | --- |
| 일반 | `normal@minishop.test` | `normal1234` | 5,000P | 정액 쿠폰 1장, 정률 쿠폰 1장 (만료일 모두 2027-12-31) |
| 포인트 많음 | `rich@minishop.test` | `rich1234` | 50,000P | 없음 |
| 신규 | `new@minishop.test` | `new1234` | 0P | 없음 |

- 이메일·비밀번호는 `.env`의 `ACCOUNT_*` 값으로 바꿀 수 있다. 바꾸지 않으면 위 값이 쓰인다.
- 이메일과 비밀번호는 입력한 그대로 비교한다. 대소문자를 구분하고 앞뒤 공백도 지우지 않는다.
- 초기 쿠폰 id는 일반 계정의 정액 쿠폰이 `1`, 정률 쿠폰이 `2`다.

| 쿠폰 | `type` 값 | 할인 | 최소 주문 금액 | 최대 할인 |
| --- | --- | --- | --- | --- |
| 정액 쿠폰 | `fixed` | 3,000원 | 20,000원 | — |
| 정률 쿠폰 | `rate` | 10% | 30,000원 | 5,000원 |

## 4. 초기 상품 (20개)

`id` 순서가 등록순이다.

| id | 상품명 | 카테고리 | 가격 | 재고 |
| --- | --- | --- | --- | --- |
| 1 | 베이직 반팔 티셔츠 | 의류 | 12,000 | 50 |
| 2 | Denim Jacket | 의류 | 45,000 | 20 |
| 3 | 린넨 셔츠 | 의류 | 29,000 | 15 |
| 4 | 와이드 슬랙스 | 의류 | 32,000 | **0 (품절)** |
| 5 | 후드 집업 | 의류 | 39,000 | 12 |
| 6 | Wool Socks | 의류 | 5,000 | 100 |
| 7 | 캔버스 토트백 | 잡화 | 18,000 | 30 |
| 8 | 가죽 카드지갑 | 잡화 | 25,000 | **1** |
| 9 | Leather Belt | 잡화 | 22,000 | 25 |
| 10 | 볼캡 | 잡화 | **15,000** | 40 |
| 11 | Silver Ring | 잡화 | 50,000 | 8 |
| 12 | 장우산 | 잡화 | 9,000 | 60 |
| 13 | 머그컵 | 생활 | 8,000 | 80 |
| 14 | Scented Candle | 생활 | **15,000** | 35 |
| 15 | 극세사 수건 | 생활 | 1,000 | 200 |
| 16 | 텀블러 | 생활 | 19,000 | 45 |
| 17 | Desk Lamp | 생활 | 35,000 | 10 |
| 18 | 쿠션 커버 | 생활 | 11,000 | 50 |
| 19 | 유리 밀폐용기 세트 | 생활 | 26,000 | 20 |
| 20 | 미니 가습기 | 생활 | 31,000 | 15 |

- 재고 0: id 4. 재고 1: id 8. 가격이 같은 상품: id 10과 14(15,000원).
- 가장 싼 상품은 id 15(1,000원), 가장 비싼 상품은 id 11(50,000원)이다.

## 5. 화면 주소

화면은 서버가 제공하는 한 페이지 앱이며 `#` 뒤 경로로 화면을 바꾼다.

| ID | 화면 | 주소 |
| --- | --- | --- |
| P-01 | 로그인 | `/#/login` |
| P-02 | 상품 목록 | `/#/products` (예: `/#/products?category=의류&q=셔츠&sort=price_asc`) |
| P-03 | 상품 상세 | `/#/products/{id}` |
| P-04 | 장바구니 | `/#/cart` |
| P-05 | 주문서 | `/#/checkout` |
| P-06 | 주문 완료 | `/#/complete/{주문번호}` |
| P-07 | 주문 내역 / 주문 상세 | `/#/orders`, `/#/orders/{주문번호}` |
| P-08 | 내 정보 | `/#/me` |

- 로그인하지 않은 상태에서 P-04~P-08에 들어가면 `/#/login?next=...`로 이동하고, 로그인하면 원래 화면으로 돌아간다.
- P-05 주문서는 들어갈 때마다 새 주문서를 연다(주문서 토큰을 새로 받는다).

## 6. 테스트 지원 API (`TEST_MODE=1`일 때만)

공통 규칙:

- 모두 `POST`이고, 본문은 JSON이다(`Content-Type: application/json`).
- 로그인은 필요 없다. 계정은 `email`로 지정한다.
- 성공하면 `200`과 `{"ok": true, ...}`가 응답된다.
- 실패하면 `400`(형식 오류) 또는 `404`(없는 상품·계정)와 `{"error": "문구", "code": "코드"}`가 응답된다.

### `POST /test/reset`

모든 데이터를 초기 상태로 되돌린다. 상품 재고·가격, 계정 포인트·쿠폰, 장바구니, 주문, 주문서, 주문 번호 일련번호가 모두 대상이다. 고정 시각도 해제해 실제 시각으로 돌아간다.

```bash
curl -X POST http://localhost:3000/test/reset
```

응답: `{"ok": true}`

로그인 세션은 유지된다. reset 뒤에도 같은 브라우저나 쿠키로 계속 쓸 수 있다.

### `POST /test/stock`

상품 재고를 지정한 값으로 바꾼다.

| 필드 | 형식 | 설명 |
| --- | --- | --- |
| `productId` | 정수 | 상품 id (1~20) |
| `stock` | 0 이상의 정수 | 바꿀 재고 |

```bash
curl -X POST http://localhost:3000/test/stock -H "Content-Type: application/json" -d "{\"productId\": 8, \"stock\": 0}"
```

응답: `{"ok": true, "product": {"id": 8, "name": "가죽 카드지갑", "stock": 0, "soldOut": true, "maxQty": 0, ...}}`

### `POST /test/price`

상품 가격을 지정한 값으로 바꾼다. (v1.1에서 추가)

| 필드 | 형식 | 설명 |
| --- | --- | --- |
| `productId` | 정수 | 상품 id (1~20) |
| `price` | 1~1,000,000 사이의 정수 | 바꿀 가격(원) |

```bash
curl -X POST http://localhost:3000/test/price -H "Content-Type: application/json" -d "{\"productId\": 15, \"price\": 1}"
```

응답: `{"ok": true, "product": {"id": 15, "name": "극세사 수건", "price": 1, "stock": 200, ...}}`

- 바꾼 가격은 상품 목록·상세와 장바구니 상품 합계에 바로 반영된다.
- 이미 만든 주문의 금액은 바뀌지 않는다.
- `/test/reset`을 하면 초기 가격으로 돌아간다.
- 범위를 벗어나거나 정수가 아닌 값(예: `0`, `1000001`, `1.5`, `"1000"`)은 `400`, 없는 상품은 `404`로 거절한다.

### `POST /test/points`

계정의 보유 포인트를 지정한 값으로 바꾼다.

| 필드 | 형식 | 설명 |
| --- | --- | --- |
| `email` | 문자열 | 계정 이메일 |
| `points` | 0 이상의 정수 | 바꿀 보유 포인트 |

```bash
curl -X POST http://localhost:3000/test/points -H "Content-Type: application/json" -d "{\"email\": \"new@minishop.test\", \"points\": 999}"
```

응답: `{"ok": true, "email": "new@minishop.test", "points": 999}`

### `POST /test/coupons`

계정에 쿠폰을 1장 지급한다.

| 필드 | 형식 | 설명 |
| --- | --- | --- |
| `email` | 문자열 | 계정 이메일 |
| `type` | `"fixed"` 또는 `"rate"` | 정액 쿠폰 또는 정률 쿠폰 |
| `expiresOn` | `"YYYY-MM-DD"` | 만료일. 그날 23:59:59(KST)까지 쓸 수 있다. 지난 날짜도 지급된다 |

```bash
curl -X POST http://localhost:3000/test/coupons -H "Content-Type: application/json" -d "{\"email\": \"new@minishop.test\", \"type\": \"rate\", \"expiresOn\": \"2026-12-31\"}"
```

응답: `{"ok": true, "email": "new@minishop.test", "coupon": {"id": 3, "type": "rate", "name": "정률 쿠폰", "expiresOn": "2026-12-31", "expired": false, ...}}`

### `POST /test/clock`

서버가 쓰는 현재 시각을 고정하거나 고정을 해제한다.

| 필드 | 형식 | 설명 |
| --- | --- | --- |
| `now` | ISO 8601 문자열 또는 `null` | 고정할 시각. 시간대를 꼭 붙인다(`+09:00` 또는 `Z`). `null`이면 고정을 해제하고 실제 시각으로 돌아간다 |

```bash
# 2026-12-14 10:00:00 (KST)로 고정
curl -X POST http://localhost:3000/test/clock -H "Content-Type: application/json" -d "{\"now\": \"2026-12-14T10:00:00+09:00\"}"
# 고정 해제
curl -X POST http://localhost:3000/test/clock -H "Content-Type: application/json" -d "{\"now\": null}"
```

응답: `{"ok": true, "fixed": true, "now": "2026-12-14T01:00:00.000Z", "nowKst": "2026-12-14 10:00:00"}`

- 고정하는 동안에는 시간이 흐르지 않는다. 그동안 만든 주문의 주문 시각은 모두 고정한 시각이다.
- 쿠폰 만료, 주문 번호의 날짜, 구매 확정(주문 시각 + 168시간) 판단이 모두 이 시각을 따른다.
- 시간대가 없는 값(예: `2026-12-14T10:00:00`)은 `400`으로 거절한다.

> PowerShell에서는 `curl`이 다른 명령의 별칭일 수 있으니 `curl.exe`를 쓰거나 `Invoke-RestMethod`를 쓴다.
> 예: `Invoke-RestMethod -Method Post -Uri http://localhost:3000/test/points -ContentType 'application/json' -Body '{"email":"new@minishop.test","points":999}'`

## 7. 서비스 API (참고)

화면이 쓰는 API다. 화면 대신 직접 호출해도 된다. 로그인하면 `sid` 쿠키가 발급되고, 로그인이 필요한 API를 로그인 없이 부르면 `401`과 `{"code": "LOGIN_REQUIRED"}`가 응답된다. 오류 응답은 모두 `{"error": "화면에 표시하는 문구", "code": "코드"}` 형식이다.

| 메서드·경로 | 로그인 | 본문 / 쿼리 | 설명 |
| --- | --- | --- | --- |
| `GET /api/session` | - | | 로그인 여부 |
| `POST /api/login` | - | `{"email", "password"}` | 로그인 |
| `POST /api/logout` | - | | 로그아웃 |
| `GET /api/products` | - | `?category=의류&q=검색어&sort=registered\|price_asc\|price_desc\|name` | 상품 목록 |
| `GET /api/products/{id}` | - | | 상품 상세 |
| `GET /api/cart` | 필요 | | 장바구니 |
| `POST /api/cart` | 필요 | `{"productId": 1, "qty": 2}` | 담기 |
| `PATCH /api/cart/{productId}` | 필요 | `{"qty": 3}` | 수량 변경 |
| `DELETE /api/cart/{productId}` | 필요 | | 삭제 |
| `POST /api/checkout` | 필요 | | 주문서 열기. `token`과 금액 항목을 준다 |
| `POST /api/checkout/quote` | 필요 | `{"token", "couponId": 1 또는 null, "points": "1500"}` | 쿠폰·포인트를 반영해 다시 계산한다 |
| `POST /api/orders` | 필요 | `{"token", "couponId", "points"}` | 주문하기. 새 주문이면 `201`, 같은 토큰으로 다시 부르면 `200`과 이미 만든 주문을 준다 |
| `GET /api/orders` | 필요 | | 주문 목록 (최신순) |
| `GET /api/orders/{주문번호}` | 필요 | | 주문 상세 (`cancelPreview`에 복원되는 쿠폰·포인트) |
| `POST /api/orders/{주문번호}/cancel` | 필요 | | 주문 취소 |
| `GET /api/me` | 필요 | | 보유 포인트, 보유 쿠폰 |
