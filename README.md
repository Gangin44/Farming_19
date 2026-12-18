# 이어온

**이어온은 사회적 약자 학생를 위한 진로 탐색과 장학·복지 정보, 대학생 멘토링을 한곳에서 연결합니다.**

학생은 관심 분야와 목표를 입력해 전공과 지원사업을 추천받고, 선택한 활동을 로드맵에 담습니다. 수업이 끝나면 과제 점수와 멘토의 피드백을 바탕으로 다음 학습 계획을 조정합니다.

이어온을 Vercel에 배포했습니다. **[배포 사이트 바로가기](https://farming-19-96w8-eq3fr6e2m-gangin44.vercel.app/)**

[시연 가이드](docs/DEMO.md) · [시스템 설계](docs/ARCHITECTURE.md) · [검증 결과](docs/RESULTS.md)

## 주요 기능

| 사용자 | 할 수 있는 일 |
| --- | --- |
| 학생 | 유사 사례와 추천 근거 확인, 장학·복지 공고 저장, 진로 로드맵 작성, 멘토링 신청, 과제 제출 |
| 대학생 멘토 | 지도 과목과 가능 시간 등록, 수업 요청 수락, 학습 자료 공유, 과제 평가와 피드백 |
| 운영자 | 멘토 자격 검토, 매칭 승인, 공고 갱신 상태 확인, 상담 신고 및 활동 인증 관리 |

## 개발 및 테스트

| 명령 | 용도 |
| --- | --- |
| `npm run check` | 린트, 타입 검사, 단위 테스트, 프로덕션 빌드 |
| `npm run demo:examples -- --smoke` | 빌드 후 세 역할의 로그인과 데이터 조회를 자동으로 확인 |
| `npm run test:e2e` | 빌드 후 Playwright로 사용자 흐름 검증 |

E2E 테스트를 처음 실행할 때는 `npx playwright install chromium`으로 브라우저를 설치합니다. Windows PowerShell에서 스크립트 실행이 제한되면 `npm.cmd`와 `npx.cmd`를 사용합니다.

## 기술 구성

- **화면** — Next.js App Router, React, TypeScript, Tailwind CSS, Recharts, FullCalendar
- **서버와 저장소** — Next.js Route Handlers, SQLite(로컬), Supabase Auth·PostgreSQL·Storage·Realtime
- **선택 연동** — OpenRouter(추천 설명·상담), pgvector(유사도 검색), LiveKit(화상 수업)

[환경 설정](docs/SETUP.md) · [데이터 수집](data/README.md) · [추천 방식](docs/04.md) · [API 명세](docs/API_SPEC.md) · [DB 구조](docs/DATABASE.md)
