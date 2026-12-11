# mini-shop

QA 회귀 범위 선정 실습(ai-qa-regression)의 테스트 대상으로 AI 빌더 세션이 만든 작은 쇼핑몰 웹 서비스.

> [!WARNING]
> **v2에는 회귀 테스트 실습을 위해 의도적으로 심은 버그 6개가 있다.** 목록과 채점은 [ai-qa-regression](https://github.com/venop/ai-qa-regression)의 [`docs/scoring/`](https://github.com/venop/ai-qa-regression/tree/main/docs/scoring)에 있다.

## 태그

| 태그 | 내용 |
| --- | --- |
| `v1` | 첫 구현 |
| `v1.1` | 테스트 지원 API `/test/price` 추가. 회귀 비교의 기준선 |
| `v2` | 쿠폰·포인트 동시 사용, 무료 배송 기준 40,000원 |

특정 버전을 보려면 `git checkout v1.1`처럼 태그를 체크아웃한다.

## 실행 방법

자세한 내용은 [`docs/release/v1-run.md`](docs/release/v1-run.md)에 있다.

- Node.js 22.9 이상. 외부 패키지가 없어서 `npm install`은 필요 없다.
- 데이터는 메모리에 둔다. 서버를 다시 시작하면 초기 상태로 돌아간다.

```bash
cp .env.example .env      # Windows PowerShell: Copy-Item .env.example .env
npm start
```

- 기본 포트는 **3000**이다(`http://localhost:3000`). `.env`의 `PORT`로 바꿀 수 있다.
- 테스트 지원 API(`/test/*`)는 `TEST_MODE=1`일 때만 켜진다. `.env.example`을 복사하면 이미 켜져 있다. 꺼져 있으면 `/test/*`는 `404`를 응답한다.
  - bash: `TEST_MODE=1 npm start`
  - PowerShell: `$env:TEST_MODE="1"; npm start`
- 개발자 테스트: `npm test`

### 테스트 계정

실습용 계정이다.

| 구분 | 이메일 | 비밀번호 | 포인트 | 쿠폰 |
| --- | --- | --- | --- | --- |
| 일반 | `normal@minishop.test` | `normal1234` | 5,000P | 정액 1장, 정률 1장 |
| 포인트 많음 | `rich@minishop.test` | `rich1234` | 50,000P | 없음 |
| 신규 | `new@minishop.test` | `new1234` | 0P | 없음 |

## 기획 문서

- [`docs/spec/v1.md`](docs/spec/v1.md): v1 기획서
- [`docs/spec/v2-changes.md`](docs/spec/v2-changes.md): v2 변경 기획
