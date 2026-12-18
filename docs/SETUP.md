# 이어온 설치와 외부 연결

기준은 Windows, Node.js 24, npm, 프로젝트 폴더 이름 eeon이다. 명령은 해당 폴더에서 실행한다. Mac과 Linux에서는 npm.cmd와 npx.cmd를 각각 npm과 npx로 바꾼다.

## 1. 대회 전에 준비할 항목

- [ ] 공지에서 미리 작성한 프롬프트, 시작 코드와 데이터 반입, 사전 설치, 허용 개발 도구·모델, 앱 내부 AI의 차감 범위, 제출 로그 범위를 확인한다. 팀의 5만 원은 팀 전체 한도로 관리한다. 지급 조건이 확정되지 않았으면 개인 키로 대체하지 않는다. 사전 코드 사용이 금지되면 이 시작 프로젝트를 대회 산출물에 복사하지 않는다.
- [ ] [Node.js](https://nodejs.org/en/download) 24와 Git, 대회가 허용한 파일 편집·터미널 지원 코딩 도구를 준비한다. 2대의 시험 기기, 이어폰, 가상 학생·멘토·관리자용 서로 다른 브라우저 프로필을 준비한다. 내장 카메라와 마이크가 동작하면 외장 웹캠이 필요 없다.
- [ ] Supabase 프로젝트, 구글 OAuth, LiveKit 프로젝트, 본인인증 채널과 기관 API의 이용·승인 가능 여부를 일찍 점검한다. 가입·승인·유료 계약을 이 키트가 대신하지 않는다. 실제 서비스 연결이나 유료 사용은 허용 범위와 비용을 확인한 뒤 진행한다.

## 2. 첫 실행

압축 안에서 실행하지 말고 짧은 경로에 풀어 둔다. 예를 들어 C:\work\eeon-kit\eeon에 package.json이 보이면 맞다. 빈 전용 폴더를 사용한다. 기존 프로젝트 위에 덮어쓰지 않는다.

**간편 실행**은 eeon 안의 START_WINDOWS.cmd를 더블클릭한다. Node 버전을 확인하고 필요한 경우 npm ci, 설정 파일 생성·점검, Playwright용 Chromium 설치와 개발 서버 시작을 순서대로 시도한다. 필요한 패키지와 브라우저를 내려받는 인터넷 연결이 필요하다. 중간에 다운로드가 막히면 화면 안내를 읽는다. 배치 파일 실행이 제한된 환경에서는 승인된 터미널로 아래 단계를 진행한다.

**PowerShell에서 직접 실행**할 때는 각 줄이 성공한 뒤 다음 줄로 간다.

```powershell
Set-Location C:\work\eeon-kit\eeon
node --version
npm.cmd ci --no-audit --no-fund
npm.cmd run setup
npx.cmd playwright install chromium
npm.cmd run doctor
npm.cmd run dev
```

브라우저에서 [시작 화면](http://localhost:3000)과 [상태 API](http://localhost:3000/api/health)를 확인한다. 첫 화면과 서버 응답은 시작 프로젝트만 검증한다. 실제 키가 없어도 된다. 개발 서버와 빌드가 같은 .next를 동시에 쓰지 않도록 프롬프트를 보내기 전에 서버 창에서 Ctrl+C로 종료한다. 파일은 보존된다. 처음 설정할 때마다 setup은 기존 .env.local을 유지한다. 잠금 파일이 바뀌면 서버를 닫고 npm.cmd ci를 다시 실행한다.

실행 전후에 팀 지시문이 달라지지 않도록 next.config.mjs에서 Next.js가 AGENTS.md에 규칙과 업그레이드 안내를 자동 추가하는 기능을 껐다. 설치 버전별 지침과 보안 공지는 직접 검토한다.

## 3. 개발 도구에 지급 키 연결

**제공된 도구나 연결 방식이 지정되면 그 방식을 우선한다.** 도구에서 eeon만 작업 폴더로 열고 파일 읽기·수정과 로컬 터미널을 지원하는 작업 모드를 선택한다. 일반 채팅창에 붙여넣기만 하면 파일이 생성되지 않을 수 있다.

| 설정 칸 | 권장 입력 |
|---|---|
| Provider | OpenRouter. OpenAI 호환 입력만 지원하는 경우 Base URL은 https://openrouter.ai/api/v1 |
| 개발용 API key | 대회 지급 키를 도구의 비밀 설정에 입력한다. 사전 연결된 도구라면 중복 입력하지 않는다. |
| 개발 모델 | **예산 방어 배정(5만 원 한도):** 01·04·06·10(아키텍처·보안·AI·동시성·최종 통합)은 `openai/gpt-6.3-astra`(기본 Medium, 막힐 때만 High), 02·03·05·07·08·09·FIX는 `openai/gpt-5.4-mini` 우선(07 LiveKit 보안만 필요 시 Astra) |
| 비용 관리 | 지급 키의 허용 모델·실제 잔액과 도구의 요청 수 제한을 확인한다. 자동 유료 재시도와 동시 에이전트는 끈다. |
| 로그 | 첫 요청 전 개발 도구의 대화·요청 기록 및 내보내기 기능을 확인한다. 팀 별칭, 세션 ID, 요청별 비용과 실제 전송문을 연결한다. |

모델 ID와 추론 강도는 별도 항목이다. 실제 허용 목록을 우선하고 단계가 끝날 때마다 요청 수, 개발 도구 전체 차감액, 앱·임베딩 지출, 미정산액과 지급 잔액을 대조한다. 기록장과 이 배분표는 결제를 막지 않는다. 차감액이 정해지지 않았으면 다음 유료 작업 전에 확인한다.

**실제 지급액 B 기준 예시**로 01~09 기능 구현에 60%, 10과 FIX에 20%, 앱·예비에 20%를 둔다. 예컨대 지급액이 정확히 35 USD라면 아래 상한의 합계는 35 USD다. 아래 숫자는 예상 소요액이나 보장액이 아니다. 팀이 쓴 금액은 중복 계상하지 않는다.

| 묶음 | 35 USD 예시 상한 | 실행 원칙 |
|---|---:|---|
| 01·04·06 | $12 | Astra Medium을 먼저 쓰고 동일 오류를 재현한 경우에만 High 필요성을 검토 |
| 02·03·05·07·08·09 | $9 | mini 우선. 07 토큰 발급·접근 제어는 별도 검토 |
| 10 | $4 | 통합 검증 및 발표자료 |
| FIX | $3 | 실패 원인별로 한 번씩 기록 |
| 앱·임베딩 | $3 | 같은 한도에서 허용됐을 때만 사용. 미허용이면 0으로 유지 |
| 예비 | $4 | 예상 밖 차감과 마지막 확인에 남김 |

지급액이 다르면 각 금액에 B/35를 곱하고 소수점 두 자리 아래를 버린다. 남은 금액은 예비로 둔다. 앱 상한은 승인된 범위 안의 숫자 하나만 입력한다. 개인 키로 부족분을 채우지 않는다. 캐시 적중률과 단계별 소요 토큰은 실제 사용 후에 판단한다.

## 4. 프로젝트 환경변수

처음에는 **변경 없이** demo와 off로 진행할 수 있다. 프로젝트 밖에 보관한 값을 직접 넣을 때만 아래를 쓴다. 브라우저로 전달되는 공개 변수는 URL과 공개용 키 두 개다. .env.local은 개발 도구에 첨부하거나 채팅·Git·제출물에 넣지 않는다. 팀원은 각자 자기 PC에서 설정한다.

```powershell
notepad.exe .env.local
npm.cmd run doctor
```

| .env.local 이름 | 어디서 받아 언제 넣는가 |
|---|---|
| APP_MODE · APP_URL | 로컬은 demo와 http://localhost:3000. 01의 DB 적용 후 실연동하려면 live와 실제 접속 주소를 사용한다. 주소 끝에 /를 붙이지 않는다. |
| IDENTITY_POLICY | 기본 production. test_only는 아래 분리 조건을 만족하는 전용 시험 서버에서만 지정한다. |
| PREVIEW_MOCK_IDENTITY · PREVIEW_MOCK_KEY | 기본 off. [시연 계정 5개 설정](PREVIEW_MOCK.md)에서만 on과 SQL로 발급한 서버 키를 함께 지정한다. |
| NEXT_PUBLIC_SUPABASE_URL | [Supabase](https://supabase.com/dashboard) 신규 프로젝트의 Connect 또는 프로젝트 설정에서 Project URL을 복사한다. |
| NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY | 같은 프로젝트의 API Keys에서 sb_publishable_로 시작하는 Publishable key를 쓴다. 기존 anon 키는 이 도구가 받지 않는다. |
| SUPABASE_SECRET_KEY | 기본은 비움. 승인된 서버 관리 작업이 요구할 때만 Secret key를 설정한다. 일반 조회와 관리자 로그인은 사용자 세션과 RLS를 사용한다. |
| AI_MODE · APP_OPENROUTER_API_KEY | 기본 off와 공란. **앱 호출이 허용된 경우에만** 서버용 승인 키를 사용하고 04의 비용 통제 구현을 확인한 뒤 live로 설정한다. 개발 전용 키는 넣지 않는다. |
| APP_CHAT_MODEL · APP_EMBEDDING_MODEL | 각각 openai/gpt-5.4-mini, openai/text-embedding-3-small 예시다. 서비스용 허용 목록·단가·임베딩 차원을 확인한다. |
| APP_AI_BUDGET_USD | 기본 0으로 실호출 차단. 승인된 앱 예산만 USD 숫자로 넣고 공급자 한도와 맞춘다. 50000을 입력하면 안 된다. |
| APP_PROMPT_LOGGING | 기본 off. 원문 보존이 필요하면 04에서 권한 제한 저장·내보내기를 구현한 뒤 허가된 합성 시험에 한해 on으로 둔다. |
| LIVEKIT_URL · LIVEKIT_API_KEY · LIVEKIT_API_SECRET | [LiveKit Cloud](https://cloud.livekit.io/)에서 같은 프로젝트의 wss:// 주소, API Key, API Secret을 준비한다. 07에서 서버가 방별 사용자 토큰을 발급한다. |
| PORTONE_STORE_ID · PORTONE_CHANNEL_KEY · PORTONE_API_SECRET | [포트원](https://admin.portone.io/) 본인인증 사용이 가능한 상점 ID, 승인된 본인인증 채널 키, V2 API Secret. 시험 채널이면 시험 상태로 기록한다. |
| CAREERNET_API_KEY · DATA_GO_KR_SERVICE_KEY | 커리어넷(직업백과+학과정보 체크)과 공공데이터포털(**일반 인증키 Decoding** 값, 각 서비스별 권한·인증 방식 확인) 키를 입력한다. 세부 매핑은 [데이터 안내](../data/README.md)를 따른다. |

변경한 뒤 서버를 다시 시작한다. 실연동 설정 전체를 검사하려면 `npm.cmd run doctor -- --live`를 쓴다. 이 명령은 live 모드, Supabase, 앱 AI의 양수 한도·키·모델, LiveKit 값이 있어야 성공한다. 일부만 연결한 상태에서는 일반 doctor를 사용한다. 두 명령 모두 로컬 형식 검사다. production의 --live는 외부 본인인증 설정 3개도 요구한다. 격리 시험 모드에서 해당 3개를 생략할 수 있으며 두 모드 모두 공공 API는 별도 확인한다. 실제 유효성·로그인·연결·잔액을 판정하지 않는다.

### 시연과 운영 분리

대상 환경은 서버의 IDENTITY_POLICY와 프로젝트 설정으로 결정한다. APP_MODE=demo는 외부 토큰을 발급하지 않는다. APP_MODE=live와 기본 production 조합에서는 양측 provider_live 확인이 필요하다. 승인 채널이 없다면 실수업은 차단한다.

제공자 시험 채널이 필요하면 운영과 다른 Supabase·LiveKit 프로젝트에 접근이 제한된 시험 배포를 만들고 IDENTITY_POLICY=test_only를 사용한다. 두 계정 모두 사전에 등록한 합성 시험 계정만 허용한다. Vercel Production에는 설정하지 않는다. 시험 결과와 실사용 증빙을 구분한다. 운영자 확인만으로는 토큰을 발급하지 않는다. 분리된 서버 구성이 불가능하면 로컬 모의 시험으로 기록하고 실연동은 차단으로 남긴다.

## 5. 단계 사이에 사람이 할 일

| 시점 | 작업 | 성공 기준 |
|---|---|---|
| 01 이후 | supabase/migrations/와 생성된 적용 안내를 검토한다. 신규 시험 프로젝트의 SQL Editor에서 순서대로 **한 번씩** 적용한다. 삭제·초기화 구문과 대상 프로젝트를 확인한다. 계정별 정책 시험은 사용자 세션으로 한다. | 테이블·제약·RLS·비공개 버킷이 생기고 타인의 행을 읽거나 쓸 수 없다. 새 마이그레이션이 생길 때마다 추가분만 적용한다. |
| 02 이후 | Supabase Auth에서 이메일·비밀번호와 필요한 SNS 제공자를 설정한다. Google Cloud의 웹 OAuth 클라이언트에 Supabase가 표시한 제공자 콜백 주소를 등록하고 클라이언트 ID와 비밀값은 Supabase Google 설정에 입력한다. | Supabase의 Site URL을 APP_URL로 지정한다. Redirect URLs에 http://localhost:3000/auth/callback 과 /reset-password의 전체 주소 및 실제 구현이 쓰는 복귀 경로를 허용하고 로그인·비밀번호 재설정을 확인한다. |
| 02~06 | 학생·멘토·운영자 시험 계정을 각각 준비한다. 운영자 계정은 신뢰할 수 있는 프로젝트 관리자가 정확한 Auth UUID를 확인해 01에서 만든 권한 부여 절차로만 지정한다. 멘토 검증과 양측 본인인증을 진행한다. | 역할별 접근이 구분된다. SNS 로그인, 휴대폰 인증, 보호자 확인, 멘토 검증을 따로 표시한다. 본인인증 미승인 시 실수업은 차단으로 남긴다. |
| 03 이후 | data/inbox/에 허용한 자료를 넣고 03에서 만든 수집 명령으로 승인된 자료원별 샘플을 한 건씩 확인한 뒤 전체 적재한다. 중복·실패·최종 정상본을 확인한다. | 가상 예시를 빼고 실제 고유 공고 수와 목표 1,000건의 차이를 확인한다. |
| 04 이후 | 서비스 AI가 허용된 경우에만 한도와 키를 적용하고 합성 입력 1건의 검색·생성·비용과 근거를 대조한다. | 검색 결과의 출처가 원문과 일치하고 비용 중복이 없다. 미허용 시 AI 미사용으로 기록한다. |
| 07 이후 | Supabase에서 필요한 메시지·알림 테이블에 Realtime 설정과 RLS를 확인한다. 두 기기에서 승인된 같은 수업으로 접속한다. | 화면 공유·상대방 영상·음성·음소거·재접속·자료 복원·취소 후 차단을 확인한다. 한 기기의 미리보기는 통화 증빙에서 제외한다. |
| 10 이후 | 제출용 파일과 실제 원문·요청 비용을 대조한다. 팀원이 맡은 기기의 기록을 먼저 백업한다. | 제3자가 설치·시연을 재현할 수 있고 미실행 항목·근거·금액이 보존된다. |

## 6. 배포 절차

1. 허용된 팀 저장소에는 eeon 내용만 넣는다. Git 변경 목록에 .env.local, private, 원본 데이터, 브라우저 백업, 로그와 테스트 영상이 없는지 확인한다. 자동 공개 배포·제출은 하지 않는다.
2. Vercel에서 팀이 지정한 프로젝트를 연결한다. 저장소가 eeon 자체면 루트는 기본값, 상위 폴더 구조를 유지했다면 package.json이 있는 eeon으로 맞춘다. Next.js, Node.js 24를 선택하고 환경별로 Settings → Environment Variables에 필요한 값만 직접 입력한다.
3. 운영 배포는 APP_MODE=live, IDENTITY_POLICY=production과 승인된 Supabase 프로젝트를 사용한다. APP_URL은 배포 HTTPS 주소로 넣고 Supabase의 사이트·복귀 주소, 본인인증 제공자 허용 도메인을 갱신한다. 배포 시 공개 환경변수가 바뀌면 다시 빌드한다. 앱 AI가 미허용이면 AI_MODE=off로 둔다.
4. 담당자 승인 후 배포한다. 상태 API, 계정 복귀, 권한 거부, 기기 연결, 스크린샷과 오류 로그를 검토한다. 다른 기기에서는 localhost가 각자의 기기를 가리키므로 동일한 배포 주소를 쓴다. 브라우저의 사이트별 카메라·마이크·화면 공유 권한을 확인한다.
5. 실패하면 같은 환경의 직전 정상 배포를 복원하고 DB 변경 호환성을 별도로 확인한다. 운영 DB를 초기화하지 않는다. 차단된 항목은 이유와 확인 경로를 남긴다.

## 7. 참고할 공식 문서

[Next.js 환경변수](https://nextjs.org/docs/app/guides/environment-variables) · [Supabase 키 구분](https://supabase.com/docs/guides/getting-started/api-keys) · [서버 인증](https://supabase.com/docs/guides/auth/server-side/creating-a-client) · [Google OAuth](https://supabase.com/docs/guides/auth/social-sign-in/auth-google) · [LiveKit 토큰](https://docs.livekit.io/frontends/reference/tokens-grants/) · [포트원 본인인증](https://developers.portone.io/opi/ko/extra/identity-verification/readme-v2) · [OpenRouter 요청](https://openrouter.ai/docs/quickstart) · [Astra](https://openrouter.ai/openai/gpt-6.3-astra) · [mini](https://openrouter.ai/openai/gpt-5.4-mini) · [임베딩](https://openrouter.ai/openai/text-embedding-3-small) · [Vercel 환경변수](https://vercel.com/docs/environment-variables/managing-environment-variables)
