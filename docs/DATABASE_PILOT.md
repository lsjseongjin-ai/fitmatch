# v12.1 데이터베이스 평가 파일럿

## 선택 및 범위

기존 코드에는 공용 상품·사이즈·실측·출처 모델과 브라우저 옷장이 있다. PostgreSQL의 관계 제약 및 트랜잭션을 이용하고 Auth를 연계하기 위해 Supabase를 **첫 평가 후보**로 한다. 계정/유료 서비스 개설이나 실제 DB 배포는 수행하지 않았다. 기존 코드·로컬 데이터 보존이 우선이다. 별도 검색 DB/큐/마이크로서비스는 도입하지 않는다.

공식 참고: [Database](https://supabase.com/docs/guides/database/overview), [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [pgTAP](https://supabase.com/docs/guides/database/postgres/testing-row-level-security), [보안](https://supabase.com/docs/guides/database/secure-data).

## 첫 마이그레이션

[SQL](../supabase/migrations/20261220000100_fitmatch_foundation.sql) — 14개 테이블. 별도 `fitmatch` 스키마에 두고 Data API 노출 목록을 변경하지 않는다.

| 영역 | 저장 구조 | 권한 |
|---|---|---|
| 판매 조직 | seller_organizations, seller_memberships, seller_drafts | 인증 사용자는 가입한 조직 및 자신의 멤버십과 조직 초안만 읽는다. 쓰기·게시·멤버십 변경은 신뢰 서버에서만 구현할 예정 |
| 공유 상품 | brands, products, product_variants, product_sizes | 서비스 전용. 공개 조회 API는 별도 검증 후 도입 |
| 데이터 출처 | sources | 조회·저장·재사용·표시를 독립 상태로 보존. 승인 근거와 확인 시각 필요 |
| 실측 | measurement_definitions, measurement_sets, measurement_values, verified_bindings | 동일 출처·후보·사이즈·버전 중복 방지. 카테고리·규약·측정 방식·단위 관계 제약 및 cm 계산. 서비스 전용 |
| 개인 옷장 | wardrobe_items, private_references | 사용자 본인만 미확정 의류 읽기·등록·삭제. 직접 소유자 지정과 기존 식별값 수정 차단. 검증 연결은 서버 전용, 동일 소유자·연결 중복과 다른 계정 의류 연결 방지 |

미확인 실측 수치는 값의 부재로 처리한다. 미파싱 원문 보존, 이미지·프로필·피드백·판매 목록과 가격/재고, 허가 변경 감사 기록, 운영 출처 게시 정책은 후속 마이그레이션 대상이다. 검증 연결 테이블의 존재나 상품 공개 상태 자체는 추천 자격이 아니다. v11.3 서버 검증 계약을 실제 저장·비교 요청과 연결해야 한다. 원본 실측 및 버전의 불변성, 권한 철회 후 삭제/보존 정책과 거래 트랜잭션은 운영 전 추가 검증한다. 현재 관리자 쓰기로 형식에 맞는 미검증 데이터를 삽입할 수 있으므로 권한 검증 없이 카탈로그 전체를 반환하지 않는다.

## 검증 및 적용 순서

1. 비운영 로컬 Supabase 환경을 준비한다(프로젝트 설정 초기화와 CLI/Docker 필요; 아직 이 저장소에는 config.toml 없음). 원격 DB로 연결하지 않는다.
2. 로컬에서 마이그레이션 적용 후 `supabase test db` 실행: [SQL 테스트](../supabase/tests/fitmatch_foundation_test.sql) 24개 단언을 작성했다. 사용자 A/B 및 익명 역할, 조직 격리, 직접 인증 권한 승격 차단, 사이즈/측정 규약/버전/소유 관계 제약을 검사한다.
3. 모든 테스트 통과 후 신뢰 서버 리포지터리를 구현한다. 인증된 세션으로 소유자를 결정하고, service_role 키는 서버 전용으로 유지한다. 소유자별 트랜잭션과 출처 권한·검증 상태 확인을 적용한다.
4. 합성 자료를 이용해 동일 상품 및 사이즈가 기존 FIT SEARCH와 SIZE CHECK의 점수·순위를 재현하는지 확인한다.
5. 실제 사용자 로그인 및 이관은 별도 구현으로 진행한다. 기존 localStorage 원문은 덮어쓰거나 자동 공개하지 않는다. 실제 외부 출처는 권한 확인 후에만 활성화한다.

## 이번 검증 결과

- 관련 기존 TypeScript 소스의 Node 테스트 제한 실행 133개 모두 통과. DB 변경이 기존 엔진을 수정하지 않았다.
- SQL 마이그레이션과 pgTAP 테스트는 작성 및 정적 점검(14개 테이블, 14개 RLS 활성화, 24개 테스트 단언)만 수행했다. PostgreSQL/Supabase CLI/Docker가 현재 환경에 없어 실제 SQL 실행 또는 보안 정책 검증은 미수행이다. 전체 기존 회귀·타입·린트·브라우저도 미실행이다. 운영 DB나 실제 고객 데이터에 적용하지 않는다.


## v12.2 공용 추천 조회와 채점 연결

- [두 번째 마이그레이션](../supabase/migrations/20261220000200_fitmatch_recommendation_read.sql): 사이즈별 운영자가 명시적으로 지정하는 `size_publications`를 추가(전체 15개 테이블). 검증 연결 및 선택 실측 세트가 동일 사이즈에 속하도록 복합 FK를 적용한다. 새 표의 도착만으로 이전 표를 교체하지 않는다.
- 서버 전용 `fitmatch.recommendation_rows` 뷰는 공개 바지, 검증 연결 및 검증된 출처·표, 저장·재사용·표시 승인만 선별한다. 현재 권한과 공개 상태를 읽기 때 재검사하며, 일반 인증·익명 사용자에게 직접 공개하지 않는다. PostgreSQL 15+ security_invoker를 사용한다. 실제 게시 검증 트랜잭션과 권한 감사·버전 불변성은 운영 전 과제다.
- [추천 어댑터](../lib/database/recommendation-read.ts)는 뷰의 신뢰 서버 조회 행을 사이즈 단위로 검증한다. 서로 다른 표 버전, 중복 치수, 원본 단위·정규화 충돌, 미검증·미허가 자료를 제외한다. 기존 점수식은 후보의 실측 6개가 완전할 때만 호출한다. 누락값을 0으로 채우지 않고 DB에 없는 가격·대상·의류 종류도 추측하지 않는다.
- FIT SEARCH에 해당하는 대표 사이즈 함수는 색상·시즌을 구분하는 variant ID별로 최고 점수 행을 고르고, SIZE CHECK에 해당하는 함수는 지정 variant의 전체 사이즈를 비교한다. 두 함수는 동일한 `searchProducts`를 재사용한다. 채점 수식은 변경하지 않고 입력 후보의 제네릭 타입만 확장했다.
- 기존 데모 Basic Straight Denim과 데일리 팬츠 28을 DB 형식의 합성 행으로 재구성한 결과, 27사이즈·96점과 모든 사이즈 순위 및 부위별 차이가 동일했다. 신규 테스트 7개 포함 제한 Node 테스트 140개 통과(신규 개발 56, 기존 관련 회귀 84).
- SQL 단언은 출처 철회, 게시 변경, 선택 버전 관계, 직접 뷰 접근 차단 등 8개를 보태 총 32개로 확대했다. 실제 SQL 실행, DB 접속 리포지터리, 화면 및 위젯 경로 전환, 전체 회귀·타입·린트·브라우저 검증은 여전히 미완료다. 기존 안정 버전과 localStorage는 변경하지 않았으며 실제 Supabase 프로젝트에 배포하지 않았다.


## v12.3 로그인 사용자 옷장 메타데이터 이관

- [미리보기·선택 함수](../lib/database/wardrobe-import.ts)는 기존 MY FIT v1 및 확인 기준 의류 v1 저장값을 읽기만 한다. 원본 파싱 실패·ID 충돌·크기 한도 도달 시 중단하며 URL 파라미터·fragment·인증정보 등 위험한 입력은 별도 누락 항목으로 안내한다. 사용자가 선택하고 승인한 항목의 이름/URL과 구매 사이즈, 이관 식별자만 RPC 인자로 구성한다. 기존 실측, 출처 URL, 카탈로그 식별 연결, 프로필, 피드백은 전송하지 않는다.
- [세 번째 마이그레이션](../supabase/migrations/20261220000300_fitmatch_wardrobe_import.sql)은 `wardrobe_import_receipts`를 추가(전체 16개 테이블)하고 로그인 역할 전용 `fitmatch.import_wardrobe_metadata` 함수를 만든다. 직접 receipt 쓰기는 허용하지 않으므로 이를 위한 제한된 security definer를 사용한다. 빈 search_path, 명시적 스키마, auth.uid()에서만 가져온 소유자, 허용 필드 검사와 명시적 확인, 최대 200개 제한을 적용한다. 브라우저에는 관리자 키나 소유자 지정 권한을 부여하지 않는다. 공식 참고: [DB 함수 보안](https://supabase.com/docs/guides/database/functions).
- 서버에서 계산한 해시와 소유자·로컬 저장 키·로컬 ID 기준 유일성으로 동일 요청을 재시도해도 중복하지 않는다. 같은 ID의 변경 내용은 충돌 상태로 반환하며 덮어쓰지 않는다. 같은 계정의 동시 이관은 advisory transaction lock으로 직렬화하는 설계다. 삭제한 의류의 receipt는 내용 대신 해시와 로컬 식별자를 유지해 재시도 시 부활하지 않는다. 계정 삭제 시 receipt도 삭제한다. 잔존 해시·식별자 보존 및 사용자 삭제 정책은 운영 전 확정한다.
- SQL 오류가 발생한 배치는 전체 롤백하고, 명시적으로 보고한 개별 충돌은 원본을 변경하지 않는다. DB의 URL 검사는 저장 메타데이터 제약이며 네트워크 접근 승인으로 이용하면 안 된다. 실제 URL에 개인 정보가 포함되지 않았는지는 미리보기에서 사용자 확인이 필요하다. 미리보기 계정과 실제 제출 계정의 동일성 확인은 추후 인증/UI 연결에 필요하다.
- 신규 미리보기 테스트 7개 포함 제한 Node 테스트 147개 통과(신규 개발 63, 기존 관련 회귀 84). [SQL 테스트](../supabase/tests/wardrobe_import_test.sql) 15개 단언 추가(전체 47개). 실제 PostgreSQL 실행·동시 요청 실환경 검증·로그인/기기 간 동기화·RPC 호출 및 화면 연결은 아직 미구현/미검증이다. 운영 DB에 적용하지 않았다. 기존 localStorage, 비교 결과와 안정 브랜치 유지.


## v12.4 판매 조직별 실측 피드 초안 제출

- [미리보기·제출 인자](../lib/database/seller-draft.ts)는 기존 판매자 CSV 파서를 재사용한다. 운영자가 조직에 할당한 feed key와 모든 seller_id가 일치해야 한다. 상품 ID, 브랜드, 대상, 바지 종류, URL, 사이즈별 가격 및 여섯 실측을 보존하며 잘못된 행·중복 사이즈·다른 판매자의 자료를 포함한 배치는 거부한다. 최대 200개 상품, 상품별 100개 사이즈, 총 1000개 사이즈의 평가 범위를 둔다. 미리보기만으로 검증·게시 권한을 부여하지 않는다.
- [네 번째 마이그레이션](../supabase/migrations/20261220000400_fitmatch_seller_draft_import.sql)은 기존 조직과 초안 테이블에 승인 feed key, 배치 해시, 제출자를 추가한다(총 테이블 수 16개 유지). `fitmatch.submit_seller_feed_draft`는 auth.uid()로 소유자/편집자 멤버십을 확인하고 조직의 feed key와 일치하는지 검사한다. 멤버십과 조직을 잠가 권한 변경과 경합을 줄인다. 뷰어·다른 조직·익명은 제출 불가이며, 숨겨진 카탈로그 또는 권한 필드가 섞인 요청을 거부한다.
- 서버 재검증 후 행 순서를 정규화하고 해시를 계산해 조직별 동일 피드 재전송은 동일 초안으로 처리한다. 다른 데이터는 별도 초안이며 일부 행만 반영하지 않는다. 실제 저장되는 payload는 미검증 상태의 비공개 초안뿐이다. 상품/실측 카탈로그와 size_publications에는 기록하지 않는다. 상품 URL은 저장용 검증이며 네트워크 접근 또는 이용 권한을 부여하지 않는다.
- 신규 Node 테스트 7개 포함 제한 실행 154개 통과(신규 개발 70, 기존 관련 회귀 84). [SQL 테스트](../supabase/tests/seller_draft_import_test.sql) 16개 단언 추가(전체 63개). PostgreSQL·동시 제출·RLS 실제 실행, 서버/화면 연동, 실제 출처 승인과 게시 트랜잭션은 미구현 또는 미검증이다. 운영 배포 없음.
- 다음은 기능 추가보다 누적 통합 검증을 우선한다. 일회용 DB에서 전체 마이그레이션 및 pgTAP 실행, 프로젝트 전체 테스트/TypeScript/ESLint/빌드 확인 후 승인된 실측의 게시 및 위젯 연결을 구현한다.

## v12.5 누적 통합 검증 (2026-12-21)

- 전체 소스와 의존성 설치 후 Node 테스트 248개, 새 `npm run typecheck`(라우트 타입 생성 포함), ESLint, Next.js 배포용 빌드 통과. OCR API의 중복 런타임 선언과 외부 조회 테스트 fixture 타입 오류를 수정했다. 운영 모드 OCR POST는 403으로 계속 차단됨을 확인했다. 전체 화면·정적 쇼핑몰 데모 11개 HTTP 경로는 200을 반환했다. 브라우저 상호작용은 실행 파일 부재로 재검증하지 못했다.
- PGlite 0.6.3 (PostgreSQL 19.0 WASM) 일회용 메모리 DB에서 실제 SQL 마이그레이션 4개를 순서대로 실행하고 기존 SQL 테스트의 32 + 16 + 15 = 63개 단언을 모두 통과했다. 이 확인은 합성 auth.users/역할/auth.uid()와 제한된 pgTAP 호환 단언 함수를 사용한다. 실제 Supabase Auth·정식 pgTAP·PostgREST·다중 세션 경합·지원 버전 차이를 대체하지 않는다. 운영 DB에는 연결하지 않았다.
- 재현: PGlite는 제품 의존성에 추가하지 않았다. 별도 임시 디렉터리에 설치한 후 기존 SQL을 실행한다.

```sh
npm install --prefix /tmp/fitmatch-db-check --no-save --no-audit --no-fund @electric-sql/pglite@0.6.3
node scripts/verify-db-pilot.mjs /tmp/fitmatch-db-check/node_modules/@electric-sql/pglite/dist/index.js
```

- 다음 단계: 실제 비운영 Supabase에서 정식 SQL 테스트와 별도 세션 격리·동시성 검증을 먼저 수행하고, 승인 실측 게시/조회·위젯 연결을 구현한다. 실제 외부 출처는 승인 전 활성화하지 않는다. 기존 localStorage 및 main 유지.

## v12.6 실제 PostgreSQL 다중 세션 및 Supabase 검증 준비 (2026-12-21)

- 제품 의존성과 운영 DB를 건드리지 않고 embedded-postgres 17.12.0-beta.19를 별도 임시 디렉터리에 설치했다. 네이티브 PostgreSQL 17.12를 loopback 임의 포트/새 임시 데이터 디렉터리/임의 암호로 실행, 마이그레이션 4개를 모두 적용했다. 종료 시 서버와 임시 데이터가 삭제된다. Auth는 합성 사용자·역할·claim 함수이며 실제 GoTrue가 아니다.
- [동시성 스크립트](../scripts/verify-db-concurrency.mjs)는 서로 다른 세션 PID와 실제 `pg_stat_activity.wait_event_type='Lock'`을 확인한다. 다음 6개 시나리오를 통과했다.
  1. 동일 사용자의 동시 이관 재시도는 기존 ID를 반환하고, 다른 사용자는 별도 의류를 저장/조회하며 상대 ID 삭제가 차단된다.
  2. 동일 이관 키의 다른 내용이 경쟁해도 원래 의류는 유지된다.
  3. 선행 요청 롤백 후 대기 중인 재시도는 정상 삽입된다.
  4. 두 판매 조직 멤버가 동일 피드를 동시에 제출해도 비공개 초안 한 건만 남고 공개 레코드는 생기지 않는다.
  5. 제출과 멤버 권한 하향이 경합할 때 하향 커밋 후 대기 중인 제출은 거절된다.
  6. 승인 피드 키 철회가 먼저 커밋되면 대기 중인 제출은 거절된다.
- 전체 Node 테스트 248개·타입·린트·배포 빌드를 다시 통과했다. 기존 SQL/추천 수식과 localStorage 경로는 변경하지 않았다.

네이티브 검증 재실행(제품 의존성 불변):

```sh
npm install --prefix /tmp/fitmatch-pg --no-save --no-audit --no-fund embedded-postgres@17.12.0-beta.19
node scripts/verify-db-concurrency.mjs /tmp/fitmatch-pg/node_modules/embedded-postgres/dist/index.js
```

- [로컬 Supabase 설정](../supabase/config.toml)은 CLI 2.122.1, PostgreSQL 17, 외부 노출 대상에서 fitmatch 스키마 제외, seed 비활성화 및 합성 사용자 전용 이메일 가입을 설정했다. CLI 설치와 설정 파싱 후 `supabase start` 시도는 Docker/Podman이 없어서 중단됐다. 실제 운영 계정이나 원격 프로젝트에 연결하지 않았다.
- [GitHub Actions](../.github/workflows/database-pilot.yml)는 PR 변경 시 독립 Ubuntu 환경에서 정식 pgTAP SQL 테스트와 [실제 로컬 Auth 검증 스크립트](../scripts/verify-supabase-auth.mjs)를 실행하도록 구성했다. Auth 검증은 임의 합성 계정 두 개의 가입·로그인·사용자 조회, 무효 토큰 거절 및 인증/익명 Data API의 fitmatch 스키마 접근 차단을 확인하도록 작성했다. 네이티브 동시성 검증도 별도 작업에서 반복한다. 운영 연동/배포 명령과 원격 키를 사용하지 않는다. 워크플로 런타임 결과가 확인되기 전 정식 Supabase 검증 통과로 보지 않는다.
- 실환경 인수 조건: 실제 Supabase CLI local start, 정식 pgTAP 63개와 Auth 검증을 모두 통과해야 한다. 이후 신뢰 서버용 조회·게시 연결을 진행한다. 임시 로컬 테스트 계정은 스택 전체 폐기 시 제거한다.

공식 실행 참고: [Supabase 로컬 테스트](https://supabase.com/docs/guides/local-development/cli/testing-and-linting), [CI 데이터베이스 테스트](https://supabase.com/docs/guides/deployment/ci/testing).

### v12.6 최종 CI 검증 결과

[GitHub Actions run 50739731557](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50739731557), 코드 커밋 `25fbe3d`에서 두 작업이 모두 성공했다. 위의 로컬 Docker 부재는 CI 실행으로 보완했다.

| 검증 | 결과 |
|---|---|
| 정식 Supabase 로컬 스택 시작·종료 | 성공 |
| 실제 pgTAP (foundation·seller·wardrobe) | 3개 파일, 63개 단언, PASS |
| 실제 Auth | 서로 다른 합성 계정 가입/로그인/사용자 조회, 무효 토큰 거절 |
| PostgREST 경계 | 익명 및 두 로그인 계정의 fitmatch 비공개 스키마 접근 거절 |
| 네이티브 PostgreSQL 독립 연결 | 6개 동시성 시나리오 재통과 |

**DB 평가 파일럿의 이번 인수 조건 통과.** 실제 운영 배포, 실제 고객 계정, 앱 세션과 SQL 호출 연동, 서버 게시/조회/UI 및 외부 출처 이용 허가는 미구현 또는 미검증이다. CI Auth 테스트는 로그인 및 비공개 API 경계를 검증하며 앱의 인증된 RPC 경로를 구현하거나 검증하지 않는다. 다음은 승인 실측 게시/조회 서버 계약과 공통 엔진 연결이다.

## v13.1 승인된 사이즈의 명시적 게시 및 철회 (2026-12-21)

- [다섯 번째 마이그레이션](../supabase/migrations/20261221000100_fitmatch_publish_size.sql)은 서비스 전용 `fitmatch.publish_size` 트랜잭션과 게시 이벤트 테이블(전체 17개), 실측 버전 최초 게시 시각을 추가한다. 공개 승인된 바지 모델, 해당 사이즈와 일치하는 검증 바인딩/실측, 출처 저장·재사용·표시 허가와 근거, garment-v1 규약, 여섯 필수 부위 및 공개용 상품 URL을 확인한다. 상품 자체 공개 상태는 별도 운영 승인 대상으로 자동 승격하지 않는다.
- 요청은 현재 바인딩 ID와 명시적 확인·사유를 요구한다. 동일 등록 재시도는 무변경, 오래된 교체/철회 요청은 충돌을 반환한다. 게시 시 부모 실측 버전을 잠그고 봉인하여 기존과 교체된 원본 수치/검증 근거를 수정할 수 없다. 상태 검증 자체의 철회는 가능하고 현재 권한을 읽을 때 다시 검사한다. 과거 봉인 버전으로 되돌리는 대신 새 검증 버전을 사용한다.
- 서비스 역할은 게시 선택/이벤트 직접 쓰기, 봉인 시각 직접 쓰기, 상품·옵션·사이즈 식별자 직접 변경을 할 수 없다. 상품 공개 상태 변경은 허용한다. 수정이 필요하면 새 버전/식별 구조로 검토한다. DB 소유자(관리자)는 신뢰 경계에 있으며, 실제 운영자의 인증·권한과 활동 감사(누가 승인했는지), 권한 철회 후 보존/삭제 정책은 향후 연동에서 확정한다.
- 이전 평가용 직접 선택은 자동 승인하지 않는다. 봉인된 버전만 공용 추천 뷰에서 선택하며, 기존 서버 어댑터가 다시 유효성과 완전성을 검사한다. 기존 공용 추천 채점식/로컬 데이터는 변경하지 않았다. 표준 URL 검사는 저장/표시 목적이며 네트워크 접근 허가가 아니다.
- [SQL 검증](../supabase/tests/publish_size_test.sql) 30개 추가(전체 93개); 기존 foundation 테스트는 새로운 게시 경로로 전환하여 32개 그대로 유지했다. PGlite 일회용 검증 93개 통과. 실제 PostgreSQL 17.12에서 기존 동시성 6개에 경쟁 게시, 게시와 수치 수정 충돌, 출처 권한 철회 후 게시 거절 3개를 추가해 총 9개 통과. Node 테스트 248개, 타입·린트·빌드 통과. 실제 [Supabase CI](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50740976846) (코드 커밋 d5f25b8) 두 작업 성공: 정식 pgTAP 4개 파일 93개 단언 PASS, Auth 및 비공개 API 경계 성공, 네이티브 동시성 9개 재통과. 다음은 서버 읽기 계층과 화면 연결이다.

## v13.2 서버 추천 조회 API 연결 (2026-12-21)

- [여섯 번째 마이그레이션](../supabase/migrations/20261221000200_fitmatch_recommendation_reader.sql)은 로그인 불가 그룹 역할 `fitmatch_recommendation_reader`와 읽기 전용 `fitmatch.read_recommendation_rows(uuid)` 함수를 추가한다(17개 테이블 유지). 함수는 승인·봉인 실측 뷰에서 현재 권한을 읽고 필요한 여섯 부위만 반환한다. 단일 variant 또는 전체를 한 스냅샷에서 읽으며 6001행 상한을 둔다. 원본 DB 테이블·직접 뷰·게시 기능·개인 옷장에 접근 권한을 주지 않는다. 일반 인증 및 익명 계정은 실행 불가이며 비공개 스키마는 Data API에 노출하지 않는다.
- 서버 [DB 연결 모듈](../lib/database/recommendation-db-server.ts)은 `server-only`, 읽기 전용 트랜잭션 및 `SET LOCAL ROLE`, 파라미터 SQL, 4개 연결 풀 제한, 연결/쿼리 시간 제한을 사용한다. 연결 오류·내부 SQL·키를 HTTP에서 노출하지 않는다. 별도 URL 환경변수 `FITMATCH_RECOMMENDATION_DATABASE_URL`가 없으면 비활성(503). 제품에 pg/서버 전용 표시 패키지를 추가했다. 원격 URL에는 `sslmode=verify-full` 필요, loopback의 일회용 시험만 `sslmode=disable` 허용. 배포용 TLS/인증서·비밀 관리·접속 정책은 운영 전 검증한다.
- 운영 연결 시 DB 관리자가 해당 읽기 역할만 상속하는 별도 LOGIN 계정을 준비하고 인증정보는 서버 환경에만 설정한다. 관리자/서비스 역할 연결 문자열을 브라우저나 로그에 노출하지 않으며 실제 계정/암호는 아직 생성하지 않았다. 테스트 스크립트는 무작위 임시 계정과 로컬 DB를 만들고 삭제한다.
- [API](../app/api/recommendations/route.ts) `POST /api/recommendations`: `{"mode":"catalog"}`(variant/사이즈 목록), `{"mode":"search","measurementsCm":{...}}`(variant별 최고 추천 사이즈, 선택적으로 excludedVariantId), `{"mode":"size_check","variantId":"<uuid>","measurementsCm":{...}}`(한 variant의 전체 순위). 치수는 cm 숫자 3개 이상·0 초과 300 이하, 허용 키 및 UUID만 사용한다. 브라우저에서 상품/실측 후보/DB 행은 신뢰하지 않는다. 요청 4096바이트, 조회 최대 6000행; 초과/잘못된 행/불완전 후보는 503, 미등록 또는 비교 불가 variant는 404, 입력 오류는 400, 정상 빈 카탈로그는 빈 배열. 서버에서 원래 추천 수식 재사용, 결과는 공개용 DTO만 반환; no-store 및 자동 데모 대체 금지. 운영 트래픽의 속도 제한·관측·DB 확장성은 후속 과제다.
- [HTTP 통합 스크립트](../scripts/verify-recommendation-api.mjs)는 임시 네이티브 PostgreSQL에 6개 마이그레이션 및 합성 상품을 실제 적용하고 제한된 별도 LOGIN 계정으로 배포 모드 Next API를 호출한다. 기존 27사이즈·96점과 전체 순위·부위별 차이 일치, 접근/쓰기 제한, 출처 승인 철회 즉시 반영, 권한 제거 후 503, 미설정 503을 통과했다. 내부 표/증거 및 가격 등 미확보 메타데이터는 반환하지 않는다. 실제 Supabase CI에는 정식 SQL 테스트 및 네이티브 HTTP 통합 테스트를 추가했다. 기존 UI는 그대로이며 v13.3에서 별도 체험용 서버 데이터 모드를 연동한다.

재현(제품 코드 커밋의 의존성 설치/빌드 후):

```sh
npm ci && npm run build
npm install --prefix /tmp/fitmatch-pg --no-save --no-audit --no-fund embedded-postgres@17.12.0-beta.19
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --import ./scripts/register-test-hooks.mjs scripts/verify-recommendation-api.mjs /tmp/fitmatch-pg/node_modules/embedded-postgres/dist/index.js
```

- 로컬 전체 Node 테스트 257개(신규 9개), 타입·린트·빌드, PGlite 102개 SQL 단언 통과. 네이티브 HTTP 통합 스크립트 5개 시나리오 통과. 최종 [GitHub Actions 실행](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50742986869) (검증 코드 커밋 05e268c): 정식 Supabase pgTAP 4파일·102개 통과, Auth·비공개 API 경계 검증 성공, 네이티브 동시성 9개·Node 257개·타입·린트·빌드 및 HTTP 5개 시나리오 재통과. 최초 CI에서는 비슈퍼유저 관리 계정의 새 역할 SET 권한과 pgTAP 스키마 접근이 필요했다. PostgreSQL 17의 트랜잭션 한정 CREATEROLE self-grant로 관리자의 역할 전환을 해결하고, pgTAP schema usage는 롤백되는 테스트 내에서만 부여했다. 제품 역할의 데이터 권한은 확대하지 않았다.

## v13.3 별도 서버 데이터 UI (2026-12-21)

- 서버 FIT SEARCH, SIZE CHECK 및 iframe이 동일한 추천 API를 사용한다. 로컬 체험의 검색·저장 형식과 기존 위젯 URL은 바꾸지 않는다. UI는 서버 응답을 검증하고 잘못된 UUID, 미등록 상품, 승인 철회, 빈 카탈로그, 연결 실패를 구분한다. 요청에는 확인한 의류 실측(cm)과 조회에 필요한 공개 UUID만 포함하며 로그인 쿠키를 보내지 않는다. 상품 URL 검색은 서버에서 승인된 레코드의 정확한 URL 일치만 허용하고 외부 조회는 하지 않는다.
- Node 262개, 타입·린트·빌드 통과. 임시 PostgreSQL 17.12, 합성 상품, Next 배포 모드, 실제 Headless Chromium의 390×844 화면에서 세 화면의 27사이즈·96점, 6부위 비교 및 전체 순위를 확인했다. 등록 URL 검색, 빈 입력에서 3개 부위 직접 입력 복구, 잘못된 식별자, 기존 로컬 위젯, 승인 철회 및 설정 누락을 검증했다. 브라우저 자동화는 테스트 전용 패키지이며 앱 의존성에 포함하지 않는다.
- 재현: `npm run build` 후 기존 HTTP 통합 스크립트의 첫 인수에 embedded-postgres 경로를, 두 번째 인수에 playwright-core@1.66.1 및 @sparticuz/chromium@158.0.1을 설치한 임시 디렉터리를 지정한다. [브라우저 검증](../scripts/verify-server-ui.mjs) · [CI](../.github/workflows/database-pilot.yml). 운영 실상품, 실제 모바일 하드웨어 및 외부 쇼핑몰 도메인의 iframe은 검증하지 않았다.

- v13.3 GitHub Actions [실행 결과](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50745070364): 코드 커밋 `af8554f`에서 두 작업 모두 성공. 실제 Supabase 정식 pgTAP 102개·Auth/API 경계, PostgreSQL 동시성 9개, Node 262개·타입·린트·빌드 및 HTTP/모바일 Chromium 통합 8개 PASS 로그를 재확인했다.

## v13.4 소비자 여정 검증 및 첫 중간 점검

- [소비자 브라우저 회귀 스크립트](../scripts/verify-consumer-journey.mjs)를 기존 임시 PostgreSQL+production Next+Chromium 통합에 추가했다. 새 컨텍스트에서 실제 UI로 MY FIT 예시 등록과 복원, 기준 한 벌 선택, 27사이즈·96점의 서버 검색→SIZE CHECK 일치, 단위 변경 전후 요청 동등성과 외부 전송 필드 제한, 일회성 통신 실패 후 재시도, 확인된 사이즈표 등록/복원과 프로필 사용, 합성 카탈로그를 실제 확인 의류로 저장하지 못하는 경계를 검사한다. 별도의 운영 DB나 외부 상품에 접근하지 않는다.
- 기존 재현 명령에 `FITMATCH_REVIEW_DIR=/tmp/fitmatch-review` 환경 변수를 지정하면 실제 브라우저 화면을 선택적으로 PNG로 캡처한다. 데이터는 테스트 전용 합성 기준 의류와 제품이다. CI에는 캡처 경로를 설정하지 않는다.
- Node 262개 및 타입·린트·빌드 통과. 이전 v13.3 검증도 재통과. 홈·옷장·추천·사이즈 확인의 데스크톱/모바일 화면을 확인했다. 아직 실제 상품 공급, 외부 쇼핑몰 임베드 테스트, 운영 배포, 실측 추천의 착용 정확성, 계정 기반 저장/이관은 별도 과제다.

- v13.4 GitHub Actions [실행 결과](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50746911413): 검증 코드 커밋 `7aed553`에서 두 작업 성공. 실제 Supabase 정식 pgTAP 102개·Auth/API 경계, PostgreSQL 동시성 9개, Node 262개·타입·린트·빌드, HTTP 및 Chromium 통합 PASS 로그 10개(소비자 흐름 2개 포함)를 확인했다.

## v14.1 계정 옷장 로컬 파일럿

- `/my-fit/account`, POST `/api/account` 및 public RPC `fitmatch_import_wardrobe`, `fitmatch_list_wardrobe`, `fitmatch_delete_wardrobe`. RPC는 security invoker로 기존 사용자 RLS와 영수증 기반 동시 이관/삭제 동작을 유지한다. private 스키마의 Data API 노출 설정은 변경하지 않는다. Auth에서 토큰으로 사용자 확인 후 같은 토큰으로 RPC를 호출하며 본문 계정 ID는 계정 변경 검출용이다.
- 서버 설정 `FITMATCH_ACCOUNT_PILOT_ORIGIN=http://127.0.0.1:3000` 및 `FITMATCH_ACCOUNT_PILOT_KEY`에 일회용 Supabase CLI의 publishable/anon 키를 지정한다. API 주소는 `http://127.0.0.1:54321` 고정, 설정 없으면 503. 실제 비밀번호/개인정보 사용 금지, 운영 서버 배포 금지. 서비스 키 거부, HTTP 로컬 전용의 HttpOnly/SameSite Strict/경로 제한 쿠키, Origin/JSON/크기/입력 제한, no-store. 접근 토큰 최대 1시간까지만 보존하며 refresh token은 저장하지 않아 만료 후 재로그인해야 한다. 로그아웃은 제공자 세션 종료를 시도하고 쿠키를 제거하지만 JWT는 자체 만료까지 유효할 수 있다. 생산 환경은 HTTPS Secure 쿠키, 이메일 확인, 세션 갱신·철회, 요청 속도 제한 및 감사 정책을 갖춘 별도 승인 이후 연결한다.
- 이관은 사용자 미리보기에서 선택/동의한 메타데이터로 한정하고 원래 로컬 데이터는 유지한다. 실측/신뢰 연결은 자동으로 서버 옷장에 복사되지 않으며 추천에 아직 연결하지 않는다. API·모바일 검증 스크립트: `scripts/verify-account-pilot.mjs` (실제 일회용 Supabase CLI 상태에서만 실행, 배포 빌드 필요).

- v14.1 GitHub Actions [최종 검증](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50751052555): 코드 `4964d76`에서 실제 Supabase pgTAP 112개·Auth/API 경계, Node 267개·타입·린트·빌드, PostgreSQL 기존 동시성 9개+계정 RPC 격리 1개, 기존 HTTP/Chromium 10개 PASS 및 실제 Supabase+Next 계정 HTTP/Chromium 2개 PASS. 계정 브라우저는 로컬 옷 등록→가입/로그인→선택/동의 이관→새로고침→로그아웃을 수행하고 로컬 원본 바이트 보존을 확인했다. 첫 CI에서 Chromium 기본 `--disable-web-security` 옵션 때문에 Origin 헤더가 누락되어 요청이 안전하게 차단됐다. 앱의 Origin 검사를 완화하지 않고 해당 브라우저 옵션을 제거했으며 기존 추천 브라우저 검사에도 적용했다.

## v14.2 계정 개인 기준 실측 파일럿

- 개인 옷장 소유자 및 옷 ID에만 연결되는 비공개 바지 실측. cm 단면/길이 3~6개(양수, 300 이하), 명시적 확인을 요구한다. 계정마다 한 벌만 활성화하며 소유자 JWT로 제한된 RPC를 호출한다. 옷 삭제 시 실측도 삭제한다.
- 다른 기기 로그인 후 독립 검색·사이즈 확인에서 기준을 불러온다. 추천 요청은 의류 실측 및 필요한 공개 상품 ID만 포함한다. 로컬 확인 실측 또는 확인된 개인 프로필을 선택해 다시 확인할 수 있으며 자동 이관하지 않는다. 공식 카탈로그 실측과 개인 실측은 분리하고 위젯 계정 공유는 하지 않는다.
- 실제 운영 인증, 개인별 착용 기록/프로필 전체 동기화, 검증된 공식 실측의 자동 연결은 후속 과제다.
- 로컬 검증: Node 271개, 타입·린트·배포 빌드 통과. 네이티브 PostgreSQL 11개(신규 동시 기준 설정 포함), 기존 실제 DB HTTP/Chromium 회귀 10개 통과. 신규 pgTAP 15개와 실제 Supabase 계정↔다른 브라우저의 추천 검사는 CI에서 실행하도록 추가했다(결과 확인 전).

- v14.2 GitHub Actions [최종 검증](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50753379400): 코드 `3d55c92`에서 두 작업 모두 성공. 정식 Supabase pgTAP 6개 파일 127개 단언, 실제 Auth/비공개 API 경계, 개인 실측 동의·타 계정 격리·삭제 연동, 독립 모바일 브라우저의 동일 계정 기준 실측 복원 및 FIT SEARCH/SIZE CHECK 모두 27사이즈·96점과 실측만 전송하는 요청을 확인했다. 기존 네이티브 PostgreSQL 11개·Node 271개·타입·린트·빌드·HTTP/Chromium 10개도 CI 통과. 실제 운영 환경·모바일 기기 및 실상품은 미검증이다.

## v15.1 판매자 센터 (개발 계정만)

- `/seller/center`는 기존 `/api/account`의 로컬 계정 세션·Origin·expectedUserId 가드를 재사용한다. 조직 선택과 판매자 ID는 멤버십 RPC에서 읽는다. 소유자/편집자의 상품 직접 입력 및 CSV는 동일한 파서를 사용해 전체 실측을 미리 보여 주고 확인 후 제출한다. 서버에서도 CSV를 다시 검증한다. 128KB 초과 파일은 배치를 나누어야 한다.
- `public.fitmatch_list_seller_organizations`, `fitmatch_list_seller_drafts`, `fitmatch_get_seller_draft`, `fitmatch_submit_seller_draft`는 security invoker로 개인 JWT의 기존 RLS와 멤버십을 적용한다. 제출은 기존 `fitmatch.submit_seller_feed_draft`에 위임한다. 조직 간 읽기/쓰기와 조회 전용 쓰기를 거부하고, 같은 배치는 기존 영수증을 반환하며 다른 데이터는 새 배치로 보존한다. 서비스 역할 키는 사용하지 않는다.
- 조직과 멤버십 및 피드 키는 개발용 DB 운영자가 배정한다. 판매자 자가 가입으로 조직 권한이 생성되지 않는다. 초안이 즉시 공개되지는 않으며 보관한 초안을 직접 수정·삭제하거나 승인/공개하는 화면은 아직 없다. 검토 승인 단계는 별도 트랜잭션으로 구현할 예정이다.
- 검증: 기존 자동 테스트에 6개 추가(277개), SQL에 20개 추가(147개, 로컬 PGlite shim). 실제 Chromium 모바일 화면에서는 합성 Supabase HTTP로 end-to-end 등록·복원·오류 경로를 확인했다. `scripts/verify-account-pilot.mjs`에는 실제 일회용 Supabase로 조직 소유자·조회 전용·타 조직 API 접근 및 공개 추천 격리, 편집자 모바일 직접 등록과 복원의 테스트를 추가했다. 정식 Supabase CI 결과는 별도로 기록한다.

## v15.2 판매자 검토·공개 파일럿
- `catalog_reviewers`는 운영 DB 관리자가 별도 배정하는 계정 목록이고 인증 사용자의 직접 등록/수정 권한은 없다. 판매자 자신의 조직과 요청자는 승인할 수 없다. 별도 초안 복제 없이 기존 초안 행에 요청 상태, 기준 버전 및 결정 기록을 저장한다. `seller_review_events`에 요청·취소·반려·승인 이력을 기록한다.
- 승인 시 조직 및 초안 잠금 아래 요청 당시의 상품별 현재 승인 초안 ID를 비교한다. 변경되었으면 승인하지 않는다. `seller_catalog_links`는 조직+판매자 상품 ID와 동일한 상품·옵션 ID를 연결한다. 기존 상품의 브랜드·이름·URL·대상·분류가 달라지면 자동 승인하지 않는다. 변경된 실측은 새 검증 세트를 만들고, 승인을 통해 이전 바인딩을 대체한다. 이 과정에서 일부 실패가 있으면 전체 배치가 롤백된다.
- 공개는 실제 근거를 확인한 독립 검토자가 명시적으로 승인하는 개발 파일럿이다. 기존 승인·철회 엔진으로 사이즈를 게시한다. 판매자 가격 및 대상/종류 정보는 초안에 보존되지만 서버 추천의 가격·재고 필터에는 아직 연결하지 않는다. 운영 데이터 출처 확인·판매자 상품별 철회 화면 및 삭제/정정 정책은 후속 작업이다.

## v15.3 공개 상품 운영 파일럿
- 판매자 `/seller/manage`에서 승인 상품별 판매 중단/재개, 사이즈별 판매자 등록 가격 및 재고 상태(미확인/있음/품절)를 수정한다. 독립 검토자 `/seller/operations`의 차단/해제는 별도의 플래그이며 판매자가 해제할 수 없다. 현재 승인 실측은 새 검토 없이는 변경되지 않는다.
- 조직 잠금, 현재 승인 초안 및 운영 revision 비교, 행별 권한, 확인과 사유, before/after 감사 이벤트를 적용한다. 실측 개정은 기존 판매자 운영 값을 유지하며 삭제된 사이즈의 offer는 제거한다. 새 사이즈는 승인 가격과 미확인 재고에서 시작한다. 전체 상품 중단, 관리자 차단, 품절 사이즈는 공용 추천 읽기에서 제외한다. 이전 검증/사용 권한 조건도 유지한다.
- 판매자 등록 가격과 재고는 실시간 쇼핑몰 연동이나 구매 가능 보장이 아니다. 재고 미확인도 추천하되 결과에 확인 필요를 표시한다. 합성 파일럿이며 실제 제휴 데이터 연결, 권한 철회 정책, 영구 상품 삭제 및 운영 HTTPS 인증은 별도 과제다.
- 자동 검증에 stale revision, 조회 전용 쓰기 차단, 셀프 차단 방지, 독립 플래그, 가격 반영, 품절 필터, 개정 뒤 offer 유지·삭제 및 API·실제 브라우저 경로를 추가했다.
- 로컬 검증: Node 283개, SQL PGlite assertion shim 196개, 타입·린트·배포 빌드 통과. 합성 RPC를 연결한 실제 모바일 Chromium에서 가격/재고, 중단/재개, 관리자 차단, 조회 전용 권한, 가로 넘침 없음 확인. 재고 선택의 접근성 라벨을 추가했다. 정식 PostgreSQL/Supabase CI 결과는 별도 확인한다.
- v15.3 GitHub Actions [최종 검증](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50794265019): 코드 `d314e76`에서 두 작업 성공. 실제 일회용 Supabase 정식 pgTAP 196개, 운영 화면의 가격·품절·재입고·중단·독립 차단·해제 및 실제 추천 API 확인. 기존 개인 기준 복원과 27사이즈·96점 회귀 유지. 최초 CI의 재고 선택 접근성 이름 오류는 라벨 추가 후 재실행에서 해결되었다.

## v16 소비자 기본 경로
`/fit-search`, `/size-check`를 승인 상품 기본 경로로 승격. 기존 `/server` 주소는 쿼리 보존 리다이렉트, 로컬 화면은 명확한 `/demo` 경로로 이동했다. 추천 API와 DB 계약은 변경하지 않았다. 검색→특정 상품 비교는 정확한 실측·표시 단위를 탭 메모리의 유효기간 60초인 일회성 상품별 인계로 전달하되 사용자 확인 후에만 요청한다. 브라우저 저장소·URL에는 실측을 추가 기록하지 않는다. 미설정 서버는 안전 실패하고 합성 상품을 자동 대체하지 않는다.
- v16 [최종 CI](https://github.com/lsjseongjin-ai/fitmatch/actions/runs/50796632389): 코드 `d0caa94` 두 작업 성공. Node 285개, 정식 Supabase pgTAP 196개, 타입/린트/빌드, 네이티브 PG 동시성, 모바일 소비자 경로·호환 리다이렉트·동일 상품 재비교 및 계정 기준 실측 인계, 실제 판매자 운영 회귀 모두 통과. 첫 CI에서는 새 로컬 옷장 제목과 구매 사이즈 필드의 테스트 선택자가 중복되어 exact 선택자로 수정했다. 기존 27사이즈·96점 유지.

### v18 상품 분류 및 사진 읽기

- 승인 스냅샷의 대상·바지 종류를 연결 테이블로 투영한다. 기존 비판매자 상품에는 분류가 없을 수 있으며 명시적 필터에서 제외된다.
- 사진은 실측표 권한과 별도로 저장 및 표시 허락·증빙·승인 시각을 확인한다. 현재는 운영자 전용 파일럿 저장 테이블이며 판매자의 직접 업로드/이미지 검토 UI가 없다. 운영자가 실제 권리 확인 후 메타데이터를 제거하고 최대 1024×1024, 256 KiB PNG로 재인코딩해야 한다. 시그니처/크기 검사만으로 전체 이미지 무결성이나 권리를 보장하지 않는다.
- 공개 추천 응답에는 사진 유무만 추가하며 제한된 추천 reader는 현재 공개된 옵션의 승인 사진만 읽는다. 증빙·원본 URL·비공개 사진은 반환하지 않는다. 구매 중단, 관리자 차단, 표시 허락 철회 후 새 요청에서는 사진을 반환하지 않는다. 이미 전달된 바이트의 사후 회수는 보장하지 않는다. 응답은 same-origin, no-store, nosniff 정책을 적용한다. 외부 이미지 URL을 자동 요청하지 않는다.
