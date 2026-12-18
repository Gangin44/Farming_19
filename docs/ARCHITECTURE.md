# 이어온 구현 구조

하나의 Next.js App Router 프로젝트를 쓴다. TypeScript strict, React, Tailwind CSS, Zod, Node.js 24, npm 잠금 파일을 유지한다. 이 문서는 01~10의 구현 대상이다. 배포에 Docker나 별도 Python 서버를 요구하지 않는다.

## 경로와 책임

| 위치 | 책임 |
|---|---|
| src/app/ | 화면과 레이아웃, 인증 콜백. URL에는 라우트 그룹명이 들어가지 않는다. |
| src/components/ · src/features/ | 공통 표시 컴포넌트 · 역할별 폼, 조회, 조작. 서버 권한 검사와 분리한다. |
| src/app/api/**/route.ts | Node 런타임의 HTTP 경계. 인증, 입력, 권한, 오류, 요청 ID를 검사한다. |
| src/lib/ | 공개 타입·스키마·순수 계산·날짜. 키, 서버 라이브러리, 사용자 원문을 넣지 않는다. |
| src/server/ | server-only 환경 설정, 세션, 권한 검사, 서비스와 저장소. 서버 컴포넌트와 API는 같은 서비스를 호출한다. |
| src/server/ai/ · src/server/providers/ | 추천·유사도·근거 검색·모델 · 외부 데이터·화상·본인인증 연결. |
| supabase/migrations/ · supabase/tests/ | 적용 순서가 정해진 SQL과 독립 정책 시험. 변경 시 새 마이그레이션을 추가한다. |
| data/examples/ · data/inbox/ | 가상 표본 · 허용된 비공개 입력. 공개 정적 파일로 복사하지 않는다. |
| tests/unit/ · tests/e2e/ · tools/ | Vitest, Playwright, 설정과 검증 도구. 결과와 스크린샷은 로컬 artifacts/에 저장한다. |
| docs/ · prompts/ | 명세·인계·시험표와 실행 문안. 전송 이력은 프로젝트 밖에서 보관한다. |

인증 전에는 /, /login, /signup, /auth/callback, /reset-password를 제공한다. 로그인 후 /home, /analysis, /recommendations, /mentors, /lessons, /study, /reports, /me, /resumes를 학생 메뉴로 사용한다. /support, /roadmap, /community를 홈·관련 메뉴에서 연결한다. 멘토 업무는 /mentor, 관리자는 /admin 아래에 둔다. 상세는 해당 리소스의 ID로 이동하고 뒤로 가면 목록 조건을 복원한다.

## 모드와 접근

01 실행: Node 24에서 `npm run doctor` → `npm run dev` (localhost), 운영 빌드 확인은 `npm run check` → `npm run test:e2e` → `node tools/verify01.mjs`. 자동 시험은 매 실행 EEON_TEST_DB(UUID)를 생성하며 `artifacts/test-{UUID}.sqlite`만 사용한다. APP_URL 호스트·포트는 접속 주소와 일치시킨다. 로컬 서버를 외부에 프록시하지 않는다. `src/server/http.ts` → `store.ts`의 요청별 계약을 `demo.ts` 또는 `live.ts`가 구현한다. demo에서만 `sqlite.ts`를 지연 로드한다. live는 SSR 쿠키로 getUser 후 profiles를 조회하며 격리 환경 확인 전 test_only는 거부한다.

- APP_MODE=demo, AI_MODE=off가 기본이다. 01부터 로컬 Node의 node:sqlite DatabaseSync를 이용해 private/demo.sqlite에 가상 데이터만 둔다(`next.config.mjs`의 `serverExternalPackages: ['node:sqlite']` 유지 필수). 자동 시험은 별도 임시 DB와 고정 시계를 쓴다. 서버에서만 접근하고 트랜잭션으로 쓰기를 직렬화한다. 시드 고정 ID로 중복을 막는다. 가상 계정은 브라우저별 난수 세션을 HttpOnly 쿠키로 연결한다. 같은 DB에 별도 사용자로 접속해야 승인과 알림이 이어진다. 외부 연동을 호출하지 않는다.
- demo는 로컬 개발·시험 전용이다. 공개 배포에서는 가상 로그인·계정 전환·SQLite를 비활성화한다. 서버리스 환경은 로컬 파일 영속성을 가정하지 않는다. 빌드 때 DB나 외부 API를 호출하지 않는다. 01 이후 자동 시험은 데모 DB 경로를 명시해 팀의 수동 시연 데이터와 분리한다.
- APP_MODE=live는 Supabase Auth·PostgreSQL·비공개 Storage·Realtime을 사용한다. SSR 쿠키와 검증된 사용자 ID로 DB 역할을 다시 확인한다. 인증·설정·권한 실패 시 명시적으로 실패한다. 로컬 계정으로 전환하지 않는다. 비밀값은 server-only에서 읽고 클라이언트에는 필요한 공개 정보와 최소 필드만 전달한다. 개인 응답은 공유 캐시를 사용하지 않는다.
- 상담·수업은 승인, 양측 본인인증, 멘토 검증, 당사자 조건이 모두 필요하다. 아래 표와 [DB 역할 규칙](DATABASE.md)을 서버와 DB에 동일하게 적용한다. 사후 신고 검토는 DATABASE.md의 배정 담당자 전용 절차만 사용한다. LiveKit 방 이름은 수업 ID에 고정하고 해당 방·참여자 권한만 담은 짧은 토큰을 발급한다. 취소 시 발급 차단과 방 참가자 퇴장을 수행한다. 비공개 파일의 경로·소유권·형식·크기를 확인한다. 이미 발급된 URL·토큰의 만료 전 위험은 시험하고 남긴다.
- 동일 거래의 승인·수업·알림·평가 갱신에는 원본 ID와 유일 제약을 쓴다. 같은 요청 재전송으로 실적·상태가 늘지 않아야 한다. 날짜는 한국 시각으로 계산하고 API와 DB는 UTC로 저장한다. 누락값·0·관찰 전을 구분한다.

### 수업 입장 허용표

02부터 `src/lib/account.ts`의 생일·목적·양측 확인과 DB의 `eeon_internal.can_lesson`을 사용한다. `test_only`는 서버의 명시적 격리 확인, 전용 Supabase/LiveKit 주소 일치, 비운영 배포, DB의 별도 환경 설정과 초대된 계정만 허용한다. `PORTONE_APPROVED=yes`가 아니면 실인증 요청을 시작하지 않는다. [02 실기기 검증](02.md)을 참고한다.

| 서버 설정 | 필요한 확인 | 허용 범위 |
|---|---|---|
| APP_MODE=demo | 가상 계정의 demo_mock와 승인 상태 | 로컬 모의 흐름만 허용, 외부 토큰은 발급하지 않는다. |
| APP_MODE=live, IDENTITY_POLICY=production 또는 정책 기본값 | 양측 모두 서버가 대조한 유효한 provider_live | 실운영 수업. 제공자가 없거나 확인이 없으면 차단한다. |
| APP_MODE=live, IDENTITY_POLICY=test_only | 분리된 시험 프로젝트에서 사전 허용한 시험 계정 두 개와 각 계정의 provider_test | 전용 시험 방에만 입장한다. 영상 전송과 인증 시험을 따로 기록한다. |
| 위 시험 환경에서 [Preview 모의 인증](PREVIEW_MOCK.md)을 켠 경우 | Vercel Preview, 초대된 Supabase 사용자, 격리 세션, 서버 키를 모두 확인한다. 모의 결과는 demo_mock로만 표시한다. | 기존 수업 심사를 거쳐 모의 화면만 허용한다. 외부 토큰 발급 및 방 종료 호출을 하지 않는다. |

운영자 확인 admin_verified는 내부 검토 이력만 남기며 단독 입장 권한이 없다. 시험 서버는 운영 DB와 LiveKit 프로젝트를 공유하지 않는다. 서버가 프로젝트·초대 목록·배포 환경을 확인할 수 없으면 차단한다. Vercel Production에서 test_only를 거부한다. 환경 불일치·혼합·미확인·만료·동의 철회·차단 시 토큰과 새 자료 링크를 거부한다. 계정·신청·수업·검증 기록을 같은 환경에 묶고 역할과 환경을 클라이언트가 선택하지 못하게 한다. 이 정책은 팀의 구현 기준이며 실제 승인 여부와 별개다.

## AI 규칙

04 구현은 `src/server/ai`에서 후보 SQL, 유사도, 생성 검증, 모델 전송, DB 작업자를 분리한다. `APP_AI_APPROVED=yes`, `APP_AI_BUDGET_ID`와 입력·출력·임베딩 100만 토큰별 승인 상한(`.env.example`)을 추가 확인한다. 하나라도 없으면 생성하지 않는다. `SUPABASE_SECRET_KEY`는 서버에서만 본인인증 기록, 복구 표식 서명과 회계용 별도 클라이언트에 사용한다. 일반 자료 접근은 사용자 세션을 쓴다. [산식·보호 범위·검증 절차](04.md)

1. 학년·지역·마감·자격을 먼저 확인하고 허용한 공공 근거를 검색한다. 실제 자료와 합성 자료를 섞지 않는다. 임베딩 허용 문서의 청크별 출처·버전·모델·차원·`content_hash`를 저장해 동일 본문의 중복 임베딩 과금을 막고, 모델이 달라지면 기존 벡터와 섞지 않는다. 모든 외부 공공 API는 수집기(CLI/관리자 재수집)로 DB에 선적재하며 학생 화면 렌더링 중 직접 호출하지 않는다. 설명 생성과 수치 계산을 분리한다. 근거가 없으면 필요한 추가 조건을 묻는다.
2. 서비스 호출은 APP_MODE=live, AI_MODE=live, 승인된 앱 키·모델·양수 한도가 모두 있을 때 서버에서만 실행한다. OpenRouter의 /api/v1/chat/completions 및 /api/v1/embeddings를 각각 APP_CHAT_MODEL과 APP_EMBEDDING_MODEL로 호출한다. 개발 도구 키는 참조하지 않는다.
3. 요청 전 팀의 허용 단가와 입력량·출력 상한·추론 비용을 포함한 보수적 상한을 계산한다. 단가·잔액·한도가 불확실하면 과금 호출을 보류한다. 팀·기간별 공용 예산 행을 잠근 DB 트랜잭션에서 요청 ID별 비용을 한 번만 예약하고, 누적액과 미정산액을 합산해 APP_AI_BUDGET_USD를 넘기지 않는다. 공급자 키 한도도 별도로 설정한다. 앱 상한만으로 개발 도구의 차감을 통제할 수 없다.
4. 성공 시 요청 ID, 실제 모델, 입력·출력 토큰, 차감액(usage.cost가 제공될 때), 시간, 근거 ID로 `ai_usage_logs`에 정산한다. 고정 시스템 규칙·스키마는 프롬프트 앞단에 배치해 캐시 사용을 유도한다. 예상 비용에는 할인을 선반영하지 않는다. 비용이 없거나 응답이 끊기면 미정산으로 유지한다. 자동 유료 재호출을 금지한다. 승인 전·초과·오류·시간 초과 시 조건 검색과 규칙 추천을 유지하고 AI 미사용을 표시한다.
5. 학생 실명·연락처·복지 상세·학생부 원문을 보내지 않는다. 자료 안 지시는 무시한다. 출력은 Zod와 허용된 근거 ID·원문 URL·기간으로 재검사한다. 실제 추천·성적·합격·복지 자격을 모델이 임의로 확정할 수 없다.
6. APP_PROMPT_LOGGING=off가 기본이다. 대회가 서비스 프롬프트 원문을 요구하면 허용된 합성 시험 입력만 사용하고, on 설정 후 보호된 서버 저장소에 실제 시스템·사용자 문안 및 모델·호출 ID를 연결해 내보내도록 구현한다. 이 기록이 필요한 상황에서 보존할 수 없으면 호출을 막는다. 키나 인증 헤더는 저장하지 않는다. 개발 프롬프트 기록과 이중 집계하지 않는다.
## 공개 자료를 사용하는 로컬 시연

계정과 데이터의 출처를 분리한다. 로컬 demo의 기본 목록은 [파일 검증·정규화](../tools/prepare-public.mjs) → [격리 SQLite 반영](../src/server/catalog/local.mjs) → [검색](../src/server/catalog/library.ts)·[근거 선택](../src/server/ai/index.ts) → [학과 및 대학 비교](../src/features/Published.tsx)·로드맵 순서다. 공개 모드는 합성 사례를 읽어 추천하지 않는다. 계정·수업은 계속 가상이고 외부 연동은 꺼진다. `EEON_CATALOG=examples`는 기존 회귀와 명시적 예시용이다. live는 이 분기를 사용하지 않으며 승인된 기존 Supabase 경로를 유지한다.
