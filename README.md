# 이어온

**이어온은 초·중·고 학생의 진로 탐색과 장학·복지 정보, 대학생 멘토링을 한곳에서 연결합니다.**

학생은 관심 분야와 목표를 입력해 전공과 지원사업을 추천받고, 선택한 활동을 로드맵에 담습니다. 수업이 끝나면 과제 점수와 멘토의 피드백을 바탕으로 다음 학습 계획을 조정합니다.

[로컬 실행](#로컬-실행) · [시연 가이드](docs/DEMO.md) · [시스템 설계](docs/ARCHITECTURE.md) · [검증 결과](docs/RESULTS.md)

## 주요 기능

| 사용자 | 할 수 있는 일 |
| --- | --- |
| 학생 | 유사 사례와 추천 근거 확인, 장학·복지 공고 저장, 진로 로드맵 작성, 멘토링 신청, 과제 제출 |
| 대학생 멘토 | 지도 과목과 가능 시간 등록, 수업 요청 수락, 학습 자료 공유, 과제 평가와 피드백 |
| 운영자 | 멘토 자격 검토, 매칭 승인, 공고 갱신 상태 확인, 상담 신고 및 활동 인증 관리 |

## 로컬 실행

**Node.js 24**와 npm이 필요합니다. 저장소에 포함된 [예시 데이터](data/examples/)로 외부 계정이나 API 키 없이 실행할 수 있습니다.

```bash
git clone https://github.com/Gangin44/Farming_19.git
cd Farming_19
npm ci
npm run build
npm run demo:examples -- stage
```

서버가 시작되면 [로그인 화면](http://127.0.0.1:3180/login)에서 **학생 A**를 선택합니다. 같은 이름(`stage`)으로 다시 실행하면 이전 기록이 유지됩니다.

> 예시 공고의 모집 상태는 실행 날짜에 따라 달라집니다. 로컬 데모에서는 조건 검색과 유사도 계산으로 추천합니다. 생성형 AI 호출은 꺼져 있으며 본인인증과 화상 수업 입장은 모의로 진행합니다.

### 첫 추천부터 수업까지

1. **학생 A** — [진로 분석](http://127.0.0.1:3180/analysis)에서 관심 분야에 `코딩`, 진로 목표에 `웹 개발`을 입력하고 **분석 갱신**을 누릅니다. 추천 근거를 확인하고 로드맵에 활동을 추가합니다.
2. **학생 A → 멘토 M → 운영자 O** — [멘토 찾기](http://127.0.0.1:3180/mentors)에서 멘토 M의 가능 시간에 맞춰 수학 수업을 신청합니다. 멘토가 수락하고 운영자가 승인하면 학생과 멘토의 일정에 같은 수업이 표시됩니다.
3. **멘토 M → 학생 A** — 멘토가 과제를 내고 학생이 제출합니다. 평가 후 학생의 학습 리포트에서 점수 변화와 다음 과제를 확인합니다.

세 역할을 동시에 시연할 때는 쿠키가 섞이지 않도록 **서로 다른 브라우저 프로필**을 사용합니다.

## 개발 및 테스트

| 명령 | 용도 |
| --- | --- |
| `npm run setup` | 로컬 설정 파일과 저장 폴더 준비 |
| `npm run dev` | [개발 서버](http://localhost:3000) 실행 |
| `npm run check` | 린트, 타입 검사, 단위 테스트, 프로덕션 빌드 |
| `npm run demo:examples -- --smoke` | 빌드 후 세 역할의 로그인과 데이터 조회를 자동으로 확인 |
| `npm run test:e2e` | 빌드 후 Playwright로 사용자 흐름 검증 |
| `npm run demo -- stage` | [한국장학재단 공개 파일](data/README.md)을 별도로 준비한 환경에서 시연 |

E2E 테스트를 처음 실행할 때는 `npx playwright install chromium`으로 브라우저를 설치합니다. Windows PowerShell에서 스크립트 실행이 제한되면 `npm.cmd`와 `npx.cmd`를 사용합니다.

## 기술 구성

- **화면** — Next.js App Router, React, TypeScript, Tailwind CSS, Recharts, FullCalendar
- **서버와 저장소** — Next.js Route Handlers, SQLite(로컬), Supabase Auth·PostgreSQL·Storage·Realtime
- **선택 연동** — OpenRouter(추천 설명·상담), pgvector(유사도 검색), LiveKit(화상 수업)

[환경 설정](docs/SETUP.md) · [데이터 수집](data/README.md) · [추천 방식](docs/04.md) · [API 명세](docs/API_SPEC.md) · [DB 구조](docs/DATABASE.md)
