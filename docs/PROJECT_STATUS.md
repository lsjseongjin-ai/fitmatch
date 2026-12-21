# FITMATCH 프로젝트 현황

> 개발 브랜치 v13.2 후속 상태: v9 안정 버전은 아래 기준을 유지한다. 별도 브랜치에는 내부 조회 공통화, 승인 외부 API 전송·실측표 검토, 저장 결정·재사용 검증, Supabase 평가용 16개 테이블 및 승인 실측 추천·옷장 이관·판매자 비공개 초안 계약을 추가했다. v12.5에서 전체 Node 테스트 248개, 타입 검사, 린트, 배포 빌드 및 HTTP 경로 검사를 통과했다. 일회용 PGlite에서 마이그레이션 4개와 SQL 단언 63개를 검증했다. v12.6에서는 실제 PostgreSQL 17.12의 독립 연결로 동시성 6개 시나리오를 검증하고 로컬 Supabase 설정 및 CI 검증 절차를 추가했다. 현재 환경 Docker 미설치 문제는 GitHub Actions의 일회용 Supabase 스택으로 보완했으며 정식 pgTAP 63개, 실제 Auth 및 비공개 API 경계 검증도 통과했다. v13.1에서 서비스 전용 사이즈 게시·철회 트랜잭션, 실측 버전 봉인 및 게시 이력, 권한 축소를 추가했다. v13.2에서 승인 추천 전용 DB 읽기 역할과 배포용 Next.js 추천 API를 연결하고 일회용 실제 PostgreSQL로 27사이즈·96점 기준 및 권한 실패를 재현했다. 화면 연결·운영 DB 배포·승인 외부 출처는 미구현이다. [DB 평가 파일럿](DATABASE_PILOT.md) · [후속 개발 상세](EXTERNAL_LOOKUP_PILOT.md)

2026-12-20 FITMATCH v9 후속 검증 기준이다. 현재 구매 전 사이즈 확인, 쇼핑몰 위젯, 맞춤 상품 검색은 바지의 **의류 실측 유사도**를 계산한다. 공용 데이터는 코드에 담긴 카탈로그이며, 개인 옷과 기준 치수는 브라우저에 저장한다.

## 기술 스택과 디렉터리

Next.js 16.4.6 App Router, React 19.3.0, TypeScript 5(strict), Tailwind CSS 4.3.3과 화면별 CSS를 사용한다. 검증 도구는 Node.js 내장 테스트 러너, TypeScript, ESLint 9다. 네이티브 OCR만 macOS의 Swift와 Vision에 의존한다. [패키지 및 실행 명령](../package.json) · [타입 설정](../tsconfig.json)

| 위치 | 역할 |
|---|---|
| `app/` | 홈, FIT SEARCH, SIZE CHECK, 위젯, MY FIT, 판매자 화면. `api/fit-ocr/`는 로컬 이미지 인식용 POST 라우트다. |
| `lib/product-search.ts`, `lib/product-storage.ts`, `lib/pants/` | 공통 채점, 로컬 상품 저장, 바지 모델과 사이즈별 옵션, 추천 필터 |
| `lib/catalog/`, `lib/measurements/` | 상품·옵션·사이즈 식별, 출처와 규약 검증, 실측 정규화 및 외부 응답 변환 |
| `lib/my-fit/`, `lib/fit-intake/`, `lib/fit-profile/`, `lib/fit-feedback/`, `lib/embed/` | 옷장, 실측 가져오기, 비교 기준, 착용 기록, 특정 상품 추천 |
| `lib/seller-import/`, `lib/seller-catalog/` | 판매자 CSV 미리보기, 실측 피드 검증 및 게시 데이터 |
| `public/`, `scripts/`, `docs/` | 정적 쇼핑몰 데모·예시 CSV, OCR·피드 게시·테스트 실행 도구, 제품 명세 및 인수 조건 |

## 구현 완료 범위

아래 표는 작업 트리에서 호출 경로를 확인한 기능이다. 검증 결과는 문서 끝에 기록했다.

| 이용 경로 | 현재 제공하는 기능 |
|---|---|
| 홈 `/` | 서비스 소개, 공통 엔진으로 계산한 예시 결과, 위젯 체험·사이즈 확인·맞춤 검색 진입. [홈](../app/page.tsx) |
| `/size-check`, `/embed?product=…` | 독립 화면에서 상품명 또는 등록 URL로 한 상품을 선택하거나 위젯에 모델 키를 지정한다. 같은 비교 폼에서 옷장·프로필·예시·수동 입력을 받아 사이즈 순위와 부위별 차이를 표시한다. `/shop-demo.html`에서 iframe을 체험할 수 있다. [독립 화면](../app/size-check/size-check-client.tsx) · [위젯](../app/embed/widget.tsx) · [데모](../public/shop-demo.html) |
| `/fit-search` | 바지 5종(데님·슬랙스·코튼·치노·카고)의 복수 사이즈 비교, 대상·종류·허리와 총장 차이 필터, cm/inch 전환, 로컬 복수 사이즈 상품 등록·복원. [검색 화면](../app/fit-search-client.tsx) |
| `/my-fit` | 예시 카탈로그에서 구매한 옷과 사이즈를 선택한다. 일치 항목이 없어도 입력한 상품명·URL과 구매 사이즈를 보관한다. 명확하게 연결된 예시 바지만 비교 기준으로 불러온다. 티셔츠·재킷 예시도 옷장에 등록할 수 있다. [옷장](../app/my-fit/page.tsx) · [카탈로그 연결](../lib/my-fit/catalog.ts) |
| `/my-fit/import`, `/my-fit/profile`, `/my-fit/feedback` | 내부 상품 조회 또는 표에서 구매 사이즈를 골라 실측을 확인·저장하고 현재 검색 기준으로 선택한다. 예시 실측은 실제 기준 의류로 저장할 수 없다. 프로필은 선택적 신체 정보와 확인된 의류 실측을 구분한다. 착용감·부위별 의견·교환 또는 반품 여부를 로컬에 기록한다. [가져오기](../app/my-fit/import/page.tsx) · [프로필](../lib/fit-profile/profile.ts) · [착용 기록](../lib/fit-feedback/feedback.ts) |
| `/seller/import`, `/seller/catalog` | 전자는 상품 CSV의 행별 검증과 미리보기, 후자는 사이즈별 실측 CSV 검증과 게시된 상품의 위젯 연결을 제공한다. 실제 피드 교체는 로컬 CLI가 검증 후 게시 모듈 전체를 교체하는 방식이다. [가져오기](../app/seller/import/page.tsx) · [실측 피드 화면](../app/seller/catalog/page.tsx) · [게시 CLI](../scripts/publish-seller-feed.mjs) |

## 추천 엔진과 데이터 흐름

1. **기준 의류 선택.** 잘 맞는 바지의 구매 사이즈에 연결된 실측 또는 확인된 프로필을 읽는다. 직접 비교할 때는 허리·엉덩이·허벅지·밑단 단면, 밑위·총장 중 세 부위 이상이 필요하다. 입력한 값은 양의 유한수여야 한다. 검색은 원래 단위와 계산용 cm를 함께 보존한다. [입력 및 채점](../lib/product-search.ts)
2. **후보 구성.** 공용 카탈로그는 합성 바지 19개 모델·71개 옵션과 판매자 피드를 합친다. 현재 판매자 쪽에도 고정 데모와 데모로 게시한 피드가 들어 있다. FIT SEARCH는 여기에 이 브라우저가 등록한 상품을 더하고, 카탈로그에서 선택한 기준 모델은 후보에서 제외한다. SIZE CHECK와 위젯은 선택한 공용 모델 안의 사이즈만 비교한다. [바지 카탈로그](../lib/pants/catalog.ts) · [판매자 데이터](../lib/pants/seller-catalog.ts) · [위젯 어댑터](../lib/embed/recommendation.ts)
3. **점수와 결과.** 공통 함수 `searchProducts`가 입력된 각 부위에서 ‘후보 − 기준’ 차이를 구한다. 절댓값을 부위별 허용치로 나눈 뒤 상한을 적용하고, 입력된 부위의 가중평균으로 감점한다. FIT SEARCH는 점수순 결과에 필터를 적용해 모델별 첫 사이즈를 고른다. SIZE CHECK와 위젯은 한 모델의 전체 순위와 최상위 사이즈의 부위별 차이를 보여 준다. [채점식](../lib/product-search.ts) · [대표 사이즈 선택](../lib/pants/search.ts)
4. **저장 경계.** 직접 등록한 상품은 `fitmatch-products`, 기존 옷장은 `fitmatch-my-fit:v1`, 확인한 가져오기 의류는 `fitmatch-confirmed-references:v1`을 쓴다. 현재 프로필과 착용 기록은 각각 `fitmatch-fit-profile:v1`, `fitmatch-wear-feedback:v1`이다. 상품 등록과 기존 옷장 등록은 Web Locks에 의존한다. 손상된 기존 상품 배열에 덮어쓰지 않는 동작과 두 옷장의 별도 읽기 경로를 이관 시 보존한다. [상품 저장](../lib/product-storage.ts) · [옷장 저장](../lib/my-fit/storage.ts) · [위젯 기준 의류](../lib/embed/references.ts)

## 부분 구현과 기술적 한계

| 영역 | 동작하는 범위 | 남은 한계 |
|---|---|---|
| URL·상품명 | 내부 카탈로그의 등록 URL 일치와 이름·브랜드 검색 | 미등록 쇼핑몰 페이지를 조회해 모델·시즌·사이즈표를 확보하는 기능은 없다. 무신사 변환기는 제공된 JSON을 처리하는 오프라인 모듈이며 결과는 미검증·재사용 권한 미확인 상태다. [내부 조회](../lib/fit-intake/lookup.ts) · [변환기](../lib/measurements/musinsa.ts) |
| 사진·사이즈표 캡처 | 로컬 macOS 개발 모드에서 OCR 실행 파일과 `FITMATCH_LOCAL_OCR=1`을 갖추면 PNG/JPEG 표를 분석하는 경로가 있다. 표 텍스트를 붙여넣거나 수정하고 구매 사이즈와 원본 수치를 확인할 수 있다. | 인식 대상은 읽을 수 있는 사이즈표다. 일반 의류 사진만으로 상품을 식별하거나 실측을 얻는 기능, 운영용 OCR, 다양한 실제 표에서의 정확도 검증이 남아 있다. [로컬 API](../app/api/fit-ocr/route.ts) · [표 복원](../lib/fit-intake/ocr.ts) · [표 검증](../lib/fit-intake/table.ts) |
| 핏 개인화·카테고리 | 잘 맞는 옷 선택이 선호 핏의 기준이 된다. 착용 결과는 별도로 기록한다. | 점수는 고정 규칙이다. 신체 정보와 착용 의견을 이용한 점수 보정, 실제 착용 적합성 평가, 상의·아우터 추천은 미구현이다. 같은 값을 cm와 inch로 각각 새로 입력하면 반올림 경계에서 순위 차이가 날 수 있다. [엔진](../lib/product-search.ts) · [기존 회귀 기준](DEVELOPMENT_ROADMAP.md) |
| 쇼핑몰·판매자 | iframe 데모, 모델 키 조회, 정적 피드 게시 | 실제 상점의 상품 ID·재고 동기화, 상점별 접근 정책, 교차 사이트 계정 공유와 실환경 검증이 남았다. 사용자·판매자 조직별 서버 저장 및 권한 관리도 미구현이다. [내장형 MVP](EMBED_MVP.md) |

## 다음 개발 우선순위

1. **외부 상품 검색과 실측 확보를 제한된 출처에서 시험한다(4단계).** 내부 조회를 먼저 시도하고, 누락된 상품은 조회가 허용된 판매자 피드 또는 외부 제공처에서 URL·상품명으로 찾는다. 품번·시즌·옵션이 모호하면 후보를 보여 주고, 구매 사이즈와 표의 단위·단면·길이 규약을 확인한다. 표 사진·캡처는 대표 샘플로 추출 성공률과 오인식률을 평가한다. 실패 시 표 수정이나 미확보 상태의 옷장 등록으로 이어간다. 저장·재사용·표시 권한을 각각 확인한 범위에서 출처, 확인 시각, 표 버전을 보존하고 중복 수집을 방지한다. [제품 명세](PRODUCT_SPEC.md) · [아키텍처](ARCHITECTURE.md)
2. **공용 DB와 개인 데이터 이관을 검증한다(5단계).** Supabase는 후보이며 채택은 미정이다. 상품·옵션·사이즈·실측 버전·출처를 공용 카탈로그로 두고, 개인 옷장·프로필·피드백과 판매 조직의 초안·공개 권한을 분리한다. 서버 조회로 전환해도 두 서비스가 같은 사이즈와 실측 버전을 채점해야 한다. 로컬 원본을 보존한 채 사용자 확인 후 가져오고, 부분 실패 후 재시도해도 중복이나 의도하지 않은 공개가 없는지 검증한다. [논리 스키마와 이관 계획](DATA_MODEL.md)
3. **쇼핑몰과 베타에서 효과를 평가한다(5단계).** 판매자 권한·게시·재고와 실제 도메인의 iframe 동작을 검증한 뒤, MY FIT 한 벌 등록 10초 목표와 추천 결과를 실제 이용 흐름에서 평가한다. 현재 구매 전환이나 반품 감소를 뒷받침하는 운영 지표는 없다. [로드맵과 기능별 인수 조건](DEVELOPMENT_ROADMAP.md)

## 이력 및 검증 기준

- `f2d104d`~`43ceedb`에서 상품 식별 모델, MY FIT, 판매자 CSV 미리보기, 복수 사이즈 검색이 순서대로 추가됐다. `85bb5e1`에서 위젯·실측 피드·프로필·로컬 OCR·착용 기록이 들어왔고, `e087ba4`에서 홈과 맞춤 검색 진입이 정비됐다.
- v9에서 독립 `/size-check`, 위젯의 옷장 선택과 홈·검색 진입 링크를 추가했다. 이름과 등록 URL이 같은 모델을 찾는지, 옷장 항목에 확인된 연결이 있는지, 일부 부위만 있는 기준 의류의 빈 값을 보존하는지를 자동 테스트로 확인했다. [v9 회귀 테스트](../lib/embed/references.test.ts) 단계별 출시 인수 조건은 계속 [개발 로드맵](DEVELOPMENT_ROADMAP.md)을 따른다.
- 2026-12-20 로컬 Chrome(390 × 844 CSS px)에서 홈의 두 진입 링크를 따라 Basic Straight Denim과 데일리 팬츠 28을 비교했다. 독립 화면과 데모 iframe에서 27사이즈·96점, 여섯 부위의 비교표와 전체 사이즈 순위가 일치했다. 실측 미연결 옷만 있는 옷장, 저장소 읽기 실패 후 예시 비교, 미등록 상품 검색과 잘못된 위젯 상품 키의 안내도 확인했다.
- 데모 iframe의 폼 제출이 차단되어 직접 입력 비교가 멈추는 문제를 수정했다. 같은 화면에서 빈 입력의 오류 안내와 세 부위 입력 후 결과 복구, 상품 변경을 확인했다. [재검증 절차](EMBED_MVP.md)
- `npm test` 178개, TypeScript 검사와 ESLint가 통과했다. FIT SEARCH의 검색·저장·복원은 자동 테스트로 확인했다. 실제 모바일 기기, 외부 쇼핑몰 도메인, 네이티브 OCR 실물 이미지와 운영 배포는 미검증이다. [테스트 계획](TEST_PLAN.md)

- 2026-12-21 v12.5: GitHub 개발 브랜치 전체 소스를 확보해 의존성 설치 후 전체 Node 테스트 248개, `npm run typecheck`, ESLint, Next.js 배포 빌드를 통과했다. Cache Components와 충돌하는 OCR의 중복 runtime 선언 및 외부 조회 테스트 타입 오류를 수정했다. 10개 화면과 정적 쇼핑몰 데모 HTTP 200, 운영 OCR POST 차단 403을 확인했다. 실제 브라우저 실행 파일이 없어 화면 조작은 미검증이다. PGlite 기반 일회용 PostgreSQL 검증으로 4개 마이그레이션 및 63개 SQL 단언이 통과했다. 실제 Supabase 및 정식 pgTAP, 실인증, 동시성 검증과 운영 적용은 남았다.

- 2026-12-21 v12.6: 임시 PostgreSQL 17.12 네이티브 서버에서 전체 마이그레이션 4개 적용 성공, 독립 DB 연결로 동시 이관/재시도/충돌/롤백, 판매자 초안 중복 및 권한·피드 키 철회 시 제출 차단을 6개 시나리오로 확인했다. 합성 인증 역할을 사용했다. 전체 Node 테스트 248개·타입·린트·빌드 통과. Supabase CLI 2.122.1 로컬 설정과 정식 pgTAP/Auth 자동 검증 워크플로를 준비했다. 이 환경에 Docker/Podman이 없어 정식 Supabase 검증 완료로 간주하지 않는다. [DB 평가 파일럿](DATABASE_PILOT.md).

- v12.6 GitHub Actions [실행 결과](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50739731557): 일회용 Supabase 시작/종료, 정식 pgTAP 3개 파일·63개 단언, 두 합성 계정 가입/로그인/사용자 조회, 무효 토큰 거절 및 익명/인증 사용자의 비공개 fitmatch Data API 접근 차단 모두 성공. 네이티브 PostgreSQL 동시성 6개도 CI에서 재통과했다. 검증 대상 코드 커밋은 `25fbe3d`이며 운영 DB 및 앱의 로그인·서버 연결은 별도 과제다.

- 2026-12-21 v13.1: DB에 승인된 바지 사이즈를 선택적으로 게시/철회하는 트랜잭션을 추가했다. 수치 6개·출처 권한·승인 상태·현재 선택 버전을 재검사하고 게시 후 변경을 차단한다. 기존 248개 Node 테스트 및 타입·린트·빌드 통과. 실제 PostgreSQL 17.12 동시성 기존 6개+게시 3개 통과; PGlite SQL 기존 63개+신규 30개 통과. GitHub 정식 Supabase pgTAP 93개·Auth·비공개 API 경계 및 동시성 9개 검증 통과([CI 결과](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50740976846), 코드 커밋 d5f25b8). 화면과 운영 DB는 아직 연결하지 않았다.

- 2026-12-21 v13.2: `/api/recommendations` (POST: catalog/search/size_check)와 PostgreSQL 추천 전용 읽기 역할, 제한된 SQL 조회 함수를 구현했다. 운영 설정 기본 비활성, 미등록·장애·빈 카탈로그 분리, 승인 철회 즉시 반영, no-store 및 입력/조회 크기 제한. 실제 임시 PostgreSQL+배포용 HTTP에서 27사이즈·96점과 모든 부위 차이 및 순위 재현, 제한 계정/권한 철회/미설정 실패 검증. Node 257개, 타입·린트·빌드, PGlite SQL 102개(기존 93+신규 9) 통과. 정식 Supabase SQL 102개·Auth 및 비공개 API 경계와 CI 프로젝트/HTTP 테스트도 성공([CI](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50742986869), 검증 코드 커밋 05e268c). 현재 앱 화면과 연결하지 않았다.

- 2026-12-21 v13.3: 기존 로컬 체험을 보존하고 서버 전용 FIT SEARCH `/fit-search/server`, SIZE CHECK `/size-check/server`, 위젯 `/embed?data=server&variant=<UUID>`를 연결했다. MY FIT·확인된 프로필·명시적 합성 기준 의류·직접 입력을 재사용하되 의류 실측(cm)과 필요한 공개 상품 ID만 제출한다. 등록된 HTTPS URL 및 상품명 검색, 비교 결과·오류·재시도를 지원한다. Node 262개·타입·린트·빌드 통과. 실제 임시 PostgreSQL+Next production+390×844 Chromium에서 검색→사이즈 확인→iframe의 27사이즈·96점, 6개 차이, 전체 순위 일치 및 직접 입력 복구, 승인 철회·미설정 오류, 기존 위젯을 검증했다. 운영 DB·실상품·외부 도메인·실제 모바일 기기는 미검증이다. 다음 v13.4에서 전체 체험, 실제 입력/저장·복원 회귀 및 첫 중간 점검을 진행한다. [재현 절차](DATABASE_PILOT.md)

- v13.3 GitHub Actions [실행 결과](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50745070364): 코드 커밋 `af8554f`에서 두 작업 모두 성공. 실제 Supabase 정식 pgTAP 102개·Auth/API 경계, PostgreSQL 동시성 9개, Node 262개·타입·린트·빌드 및 HTTP/모바일 Chromium 통합 8개 PASS 로그를 재확인했다.

- 2026-12-21 v13.4: 첫 중간 점검용 소비자 여정을 검증했다. MY FIT·확인된 옷 등록 화면에서 서버 맞춤 상품 및 구매 전 비교로 직접 이동할 수 있고, 옷장에 비교 가능한 의류가 한 벌이고 저장소 읽기가 정상인 경우 한 번의 선택으로 실측을 불러온다. 로컬 저장 형식 및 기존 경로 유지. 실제 일회용 DB + Next 배포 모드 + 390×844 Chromium에서 홈→예시 옷장 등록→새로고침 복원→서버 검색→SIZE CHECK, cm/inch 전환의 요청 동일성, 요청 개인정보 최소화, 통신 실패 후 재시도, 예시 상품의 확인 저장 차단, 사이즈표 오류/수정→확인 저장/복원→프로필 활성화→추천(27사이즈·96점)을 검증했다. 기존 위젯·권한 철회·미설정 테스트도 재통과. Node 262개·타입·린트·빌드 통과. 실제 실행 화면을 데스크톱/모바일에서 캡처했다. 실상품/운영 DB/외부 도메인 및 실제 모바일은 아직 미검증이며 중간 검토 후 로그인 기반 이관과 판매자 게시 UI를 진행한다.

- v13.4 GitHub Actions [실행 결과](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50746911413): 검증 코드 커밋 `7aed553`에서 두 작업 성공. 실제 Supabase 정식 pgTAP 102개·Auth/API 경계, PostgreSQL 동시성 9개, Node 262개·타입·린트·빌드, HTTP 및 Chromium 통합 PASS 로그 10개(소비자 흐름 2개 포함)를 확인했다.

- 2026-12-21 v14.1: 계정 옷장 개발 파일럿. `/my-fit/account`에서 테스트 계정 이메일 가입/로그인, 선택한 로컬 옷 메타데이터 가져오기, 목록 및 삭제를 제공한다. 로그인은 Supabase Auth에 위임하고 검증된 사용자 JWT로만 좁은 public RPC 3개를 호출하며 기존 private fitmatch 스키마·RLS·이관 영수증을 보존한다. 쿠키는 HttpOnly/SameSite Strict 및 API 경로 한정, 로컬 HTTP 전용, Origin 검증, 계정 변경 가드, no-store이며 서비스 역할 키·refresh token·운영 연결은 사용하지 않는다. 가져오기 전 미리보기/선택/동의, 원본 보존, 충돌/삭제 재시도 처리. 옷 이름/상품 링크/구매 사이즈만 이관하고 실측·핏 프로필·착용 기록·기존 식별 링크는 미이관이므로 아직 추천에는 로컬 기준 옷을 사용한다. 다음 단계: 확인된 계정 기준 의류 및 프로필 연결, 실제 서비스 가입/세션 갱신·보안 정책, 판매자 화면 연결.
- 중간 점검 피드백: AI 생성 인물 사진 제거(정리 시 실제 사용 권한 확인 사진 또는 비인물 구성), 사용자 화면의 서버/내부 용어 및 기능 구분 개선, 입력·가독성·디자인·중복 서비스 정리는 소비자/판매자/상품 데이터/추천 연결 후 수행한다. 구조적 문제는 각 개발 단계에서 개선한다.

- v14.1 GitHub Actions [최종 검증](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50751052555): 코드 `4964d76`에서 실제 Supabase pgTAP 112개·Auth/API 경계, Node 267개·타입·린트·빌드, PostgreSQL 기존 동시성 9개+계정 RPC 격리 1개, 기존 HTTP/Chromium 10개 PASS 및 실제 Supabase+Next 계정 HTTP/Chromium 2개 PASS. 계정 브라우저는 로컬 옷 등록→가입/로그인→선택/동의 이관→새로고침→로그아웃을 수행하고 로컬 원본 바이트 보존을 확인했다. 첫 CI에서 Chromium 기본 `--disable-web-security` 옵션 때문에 Origin 헤더가 누락되어 요청이 안전하게 차단됐다. 앱의 Origin 검사를 완화하지 않고 해당 브라우저 옵션을 제거했으며 기존 추천 브라우저 검사에도 적용했다.

- 2026-12-21 v14.2: 계정 옷장에 사용자가 명시적으로 확인한 개인 바지 실측(cm, 3~6부위)을 저장·삭제하고 한 벌을 추천 기준으로 지정하는 개발 파일럿을 구현했다. 독립 서버 FIT SEARCH/SIZE CHECK에서 로그인 계정의 기준 실측을 불러올 수 있다. 기존 로컬 데이터는 유지하며, 동의 없는 자동 이관·공식 카탈로그 승격·외부 위젯 계정 공유·착용 기록 동기화는 하지 않는다. 운영 로그인·실상품 연동 및 공식 검증 실측 자동 연결은 후속 과제다. 판매자 초안·승인 UI 연결을 다음 단계로 둔다.
- 사용자 확정 수익 모델: 제휴 쇼핑몰 1~2개월 무료 체험 후 구독, 소비자 앱 초기 무료, 구독 미도입 쇼핑몰은 별도 성과형 제휴 계약이 가능한 경우에만 구매 수수료를 받는다. 추천 순위는 수익 모델과 분리하며 결제·성과 추적은 아직 미구현이다. [제품 명세](PRODUCT_SPEC.md)
- v14.2 로컬 검증: Node 271개, TypeScript/ESLint/빌드, 네이티브 PostgreSQL 11개 및 기존 DB HTTP/Chromium 10개 PASS. 신규 정식 Supabase pgTAP와 계정 기반 기기 간 브라우저 추천 자동 검증은 CI 결과 확인 대상이다.

- v14.2 GitHub Actions [최종 검증](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50753379400): 코드 에서 두 작업 모두 성공. 정식 Supabase pgTAP 6개 파일 127개 단언, 실제 Auth/비공개 API 경계, 개인 실측 동의·타 계정 격리·삭제 연동, 독립 모바일 브라우저의 동일 계정 기준 실측 복원 및 FIT SEARCH/SIZE CHECK 모두 27사이즈·96점과 실측만 전송하는 요청을 확인했다. 기존 네이티브 PostgreSQL 11개·Node 271개·타입·린트·빌드·HTTP/Chromium 10개도 CI 통과. 실제 운영 환경·모바일 기기 및 실상품은 미검증이다.

- v14.2 GitHub Actions [최종 검증](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50753379400): 코드 `3d55c92`에서 두 작업 모두 성공. 정식 Supabase pgTAP 6개 파일 127개 단언, 실제 Auth/비공개 API 경계, 개인 실측 동의·타 계정 격리·삭제 연동, 독립 모바일 브라우저의 동일 계정 기준 실측 복원 및 FIT SEARCH/SIZE CHECK 모두 27사이즈·96점과 실측만 전송하는 요청을 확인했다. 기존 네이티브 PostgreSQL 11개·Node 271개·타입·린트·빌드·HTTP/Chromium 10개도 CI 통과. 실제 운영 환경·모바일 기기 및 실상품은 미검증이다.

- 2026-12-21 v15.1: 계정 기반 판매자 센터 `/seller/center`를 연결했다. 승인된 조직의 소유자·편집자는 직접 상품/복수 사이즈 입력 또는 CSV 파일(128KB 이하)을 미리보기 및 명시적 확인 후 비공개 배치 초안으로 저장할 수 있다. 조회 전용 멤버는 자기 조직의 초안 목록·실측 상세만 열람한다. 기존 CSV 체험과 로컬 사용자 저장은 변경하지 않았다. 수정본은 새 배치로 제출하며 기존 초안은 보존한다. 상품 ID와 사이즈별 가격/여섯 부위 실측을 서버가 다시 검증하고 기존 DB의 권한 검사·중복 방지 트랜잭션을 사용한다. 네 개의 좁은 인증 RPC만 노출되며, 승인·공개하거나 추천 카탈로그에 자동 반영할 수 없다. 판매 조직 배정은 아직 운영자 작업이다.
- v15.1 검증: Node 자동 테스트 277개, TypeScript·ESLint·배포 빌드 통과. PGlite 일회용 DB에서 마이그레이션 9개 및 SQL 단언 147개(신규 20개 포함; 합성 인증/pgTAP shim) 통과. 실제 Chromium 390×844 + 배포용 Next.js + 합성 Supabase HTTP 응답으로 로그인·직접 등록·입력 변경 후 미리보기 무효화·확인 체크·동일 배치 재시도·저장 복원·잘못된/정상 CSV·조회 전용 권한 안내·화면 폭을 검증했다. 신규 실제 Supabase Auth/RPC/브라우저 CI 테스트를 준비했으며 정식 스택 결과와 운영 환경은 별도 확인 대상이다.
- 다음: 초안 단위의 수정·철회·검토 요청 이력, 신뢰된 운영자 승인과 상품/사이즈/실측 버전 연결 및 기존 게시 트랜잭션 연계. 승인과 공개 정책을 확정한 후 실상품/재고/위젯 통합과 베타, 디자인 정리, 구독·성과형 제휴 구현으로 진행한다.

- v15.1 GitHub Actions [최종 검증](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50790129067): 코드 커밋 `c566e28`에서 두 작업 성공. 정식 Supabase pgTAP 7개 파일·147개 단언, 실제 Auth/API 경계, 판매자 소유자의 확인·동일 배치 재시도, 조회 전용 쓰기 차단, 타 조직 접근 차단, 비공개 초안의 공개 추천 제외를 검증했다. 실제 Supabase+Next+390×844 Chromium에서 편집자의 직접 등록·확인·새로고침 후 초안 상세 복원 및 기존 계정 추천 27사이즈·96점 회귀도 통과했다. PostgreSQL 동시성 및 기존 HTTP/브라우저 추천 테스트 역시 CI 성공. 운영 상품과 실제 쇼핑몰 도메인, 승인/공개 업무 흐름 및 실결제는 미구현 또는 미검증이다.
