<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# FITMATCH 개발 원칙

## 제품과 데이터

- FITMATCH는 온라인 패션 쇼핑의 핏과 사이즈 불확실성을 줄이는 전문 기술 서비스다. 구매 전 특정 상품의 사이즈 추천과 이를 상품 상세 페이지에서 이용할 수 있는 쇼핑몰 내장형 솔루션을 우선한다.
- 맞춤 상품 검색은 사용자가 이미 잘 입는 옷과 선호하는 핏을 기준으로 다른 상품과 사이즈를 찾는 차별화 기능이다. 두 서비스는 동일한 추천 엔진과 상품 데이터베이스를 공유하는 구조로 개발한다. 현재는 공용 카탈로그와 실측 채점 함수를 재사용하고 서버 DB 도입 후에도 같은 상품·사이즈를 참조한다.
- 상품 URL, 상품명, 사진, 사이즈표 캡처로 실측을 확보하는 경로를 우선한다. 기존 옷과 구매 사이즈를 선택하면 확인된 데이터를 재사용하고, 모호한 상품이나 표는 필요한 부분만 사용자에게 확인한다. 소비자의 직접 치수 입력은 보완 수단으로 둔다.
- 현재 추천 대상은 남성·여성·유니섹스 바지다. 상품, 사이즈, 카테고리별 측정 부위와 측정 방식을 분리해 전체 의류로 확장할 수 있게 한다. 신체 치수와 의류 실측을 구분한다.

## 화면과 콘텐츠

- 홈에서는 어떤 구매 고민을 어떻게 해결하는지 먼저 보여 주고, 곧바로 사이즈 비교·위젯 체험과 맞춤 상품 검색으로 연결한다.
- AI 생성 인물 및 패션 모델 이미지를 사용하지 않는다. 과도한 카드, 그라데이션, 장식을 지양한다. 추상적인 홍보 문구 대신 어떤 옷의 어느 부위가 몇 cm 다른지처럼 이용자가 판단할 수 있는 정보를 제시한다.

## 작업과 검증

- 원본 프로젝트에 직접 수정한다. 불필요한 개발 사본이나 별도 패치 파일을 만들지 않는다. 작업 전 Git 상태를 확인하고 기존 미커밋 작업을 보존한다.
- 정상 동작하는 검색·추천 결과와 저장·복원 흐름을 회귀 기준으로 삼는다. 저장 형식을 바꿀 때는 기존 사용자 데이터의 읽기 호환성과 실패 후 복구를 확인한다.
- 기능 구현 후 프로젝트 루트에서 `npm test`, `./node_modules/.bin/tsc --noEmit --incremental false`, `npm run lint`를 실행한다. 가능한 경우 실제 브라우저에서 변경한 기능의 진입 경로, 정상 결과와 실패 시의 동작을 확인한다.
- 완료 보고에는 실행한 검사와 결과, 확인이 남은 환경·동작을 명시한다. 검증하지 않은 기능을 완료로 보고하지 않는다. 현재 구현 범위와 다음 개발 순서는 [프로젝트 현황](docs/PROJECT_STATUS.md)과 [개발 로드맵](docs/DEVELOPMENT_ROADMAP.md)을 참고한다.
