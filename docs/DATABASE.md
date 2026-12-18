# 이어온 데이터베이스 계약

## Preview 증분

기존 시연 전용 DB는 [설정 순서](PREVIEW_MOCK.md)를 따른다. `preview-only.sql`로 확인된 Auth UID 3개 또는 5개를 등록한다. 역할·환경 충돌 시 중단한다. `preview-mock.sql`은 원래의 `my_account` 및 `eligible` 검사를 보존하고 격리된 요청에만 모의 결과를 사용한다. `eeon_internal.preview_mock_config`에 서버 키의 해시, `preview_mock_checks`에 사용자별 연령대·확인 시각·만료 시각을 보관한다. 두 테이블은 클라이언트의 직접 접근을 차단한다.

`preview_mock_ready()`는 PostgREST 요청의 서버 전용 헤더와 초대 계정 및 DB 격리 상태를 확인한다. `preview_mock_identity(band,expiry)`는 학생·멘토 자신의 결과만 최대 168시간 저장한다. `preview-mock-five.sql`은 2·2·1 구성에서만 다섯 건을 일괄 설정한다. 실제 `identity_checks`와 동의·멘토 승인은 수정하지 않는다. `preview-mock-disable.sql`로 키와 모의 결과를 폐기할 수 있다. 일반 가입 권한 및 격리 정책은 그대로 유지된다.

0015 다음 0016의 `funding_references(cmd jsonb)`는 로그인한 학생에게 한국장학재단 공식 파일 15116988·15028252의 미심사 행만 지정 필드로 반환한다. 직접 SELECT 권한, 승인 상태, 검증 지표, 벡터, 추천 저장 규칙을 바꾸지 않는다. `preview-only.sql`은 마이그레이션이 아니다. 공개 가입을 차단한 전용 시험 프로젝트에만 적용한다. 인증된 사용자와 서버 역할의 PostgREST 요청에서 `preview_session_ready()`로 플래그를 확인한다. 역할 설정 권한 및 설정 재로드가 필요하다. 시험 종료 시 전용 프로젝트를 폐기하고 운영 DB로 승격하지 않는다.


## 01 공통 규칙

- 01 적용 순서·시험 제한은 [SQL 검토 안내](../supabase/README.md)를 따른다. `student_records.share_goal`은 공유 필드 선택이고 live에는 별도 `share_goal` 및 `lesson` 목적 동의가 필요하다. `match_history`는 전이별 추가 전용이다. 비공개 Storage의 `eeon-lessons`는 수업/소유자/파일 UUID 경로만 등록한다.

- 스키마·RLS·함수·인덱스를 `supabase/migrations/`에 순서대로 기록한다. `data/`에는 재배포 가능한 근거 자료와 합성 예시만 둔다. demo는 별도 저장소와 가상 세션으로 격리한다. 운영 DB·인증·외부 API 연결 없이 동일한 규약을 적용한다.
- 기본키는 단수명_id(UUID), 참조는 FK, 생성 시각은 `created_at`이다. 시각은 UTC `timestamptz`로 저장하고 Asia/Seoul로 표시한다. 날짜만 있는 공고는 원문 날짜와 시각 명시 여부를 보존한다.
- 모든 노출 테이블과 비공개 Storage에 RLS를 켜고 기본 거부한다. 요청마다 서버가 인증 사용자와 DB 역할을 확인한다. 일반 쿼리는 사용자 세션으로 실행한다. 권한이 필요한 변경은 실행 권한을 제한한 DB 함수에서 행 잠금 후 당사자·상태를 재검증한다. 관리자 키는 server-only 환경 변수로 격리한다.

## 02 가입·역할

`0006_members.sql`은 01 다음에 한 번 적용한다. `profiles.member_data`는 직접 읽기·쓰기를 허용하지 않으며 `my_account`/`save_member`에서 본인과 목적 동의를 재검사한다. `mentor_profiles.weekly_slots`는 한국 기준 반복 요일·시간이며 `availability`의 개별 UTC 예약 구간과 구분한다. `attest_identity`만 서버의 공급자 대조 뒤 제한적으로 호출한다. `eeon_internal.guardian_evidence`는 승인된 대리 관계 확인 담당자가 동의 ID·학생 ID·확인 참조·확인 시각·만료를 연결한 자료만 허용하며 1회 소비한다. 휴대폰 인증만으로 대리 관계를 인정하지 않는다.

`profiles.user_id`는 `auth.users.id`를 참조하는 PK다. `role`은 student / mentor / admin이다. 가입 시 서버가 학생 또는 멘토로 등록하고 관리자는 별도로 부여한다. 요청 본문·사용자 메타데이터의 권한 값은 신뢰하지 않는다. 본인은 허용된 프로필 필드만 수정한다.

- `profiles`에 `age_band`(under14, 14plus, unknown), `age_checked_at`, `age_recheck_at`를 두고, `consents`(동의 버전·철회·`guardian_verified_at`), `identity_checks`(확인 결과·`verification_method`: `provider_live`/`provider_test`/`admin_verified`/`demo_mock`·일시)를 기록한다. `mentor_profiles`의 전공·과목·경험과 `availability`를 연결한다. 관리자가 `verification_status`를 pending에서 verified 또는 rejected로 변경한다. 공개 조회·매칭은 verified만 허용한다. 검증 근거 변경 시 pending으로 되돌린다.
- 출생연도 단독 판정을 금지한다. 서버에서 승인된 연령 정보나 확인한 생년월일·한국 기준일로 생일이 지났는지 판정한다. 연령 구간·확인 시각·재확인 시점만 최소 보관한다. 불명·만료 시 재확인한다. 동의가 필요한 기능은 해당 동의나 대리인 확인이 없거나 철회됐을 때 보류한다. 본인·보호자 확인과 멘토 검증을 서로 대체하지 않는다.
- `identity_checks`는 사용자·환경·검증 방법·상태·검증 시각·유효기한·공급자 확인 참조를 둔다. 사용자 직접 쓰기는 차단한다. 운영·시험·모의별 허용 수단은 ARCHITECTURE.md의 입장 허용표를 따른다. 승인·검증·동의는 입장 시 다시 확인한다.
- `student_records`의 학생부·성적·흥미·학습 환경은 본인 전용이다. 멘토에게는 승인된 수업에 필요한 공유 항목만 제공한다.

## 03–05 근거·추천·학습

03 증분 `0007_catalog.sql`: `sources`에 원천 식별·자료 유형·기준일·정규화본·내용 해시를 보관한다. 미확정 회차는 원천별 비공개 검토 상태로 두고 확인 후 최초 한 번만 사업·회차 ID로 연결한다. 최초 확정 원천이 대표다. 보조 원천은 근거·이력을 보존하되 대표 정보를 덮지 않는다. 주요 조건 변경 시 대표 revision 단위로 찜한 사용자에게 한 번 알린다. `tasks.activity_day`와 `roadmap_stage`는 같은 source_opportunity_id를 사용한다. 일반 요청은 사용자 세션 `support_action`, 별도 승인 CLI만 `import_catalog`·`catalog_failure`·`catalog_metrics`를 호출한다. [수집 절차](../data/README.md) 참조.

- `sources`에 기관·원문 URL·이용 조건·수집일·버전을 기록한다. `opportunities`에 종류·대상·지역·신청 기간·신청처·출처를 저장한다. `opportunity_sources`에 UNIQUE(provider,dataset_id,external_id)를 두고 사업·회차 단위인 `opportunities.opportunity_id`를 canonical_id로 참조한다. 원천 변경은 같은 ID의 이력으로 보존하고 여러 출처의 동일 회차는 알림·실적을 한 번만 센다. 중복 여부가 불명확하면 검토를 요청한다. 마감·불일치 건을 제외하고 미확인 조건을 표시한다. `bookmarks`는 사용자와 공고의 조합이 유일하다.
- `resources`(kind: `기관`/`지역집계`/`학습자료`/`학과`/`직업`/`대학`/`자격`, `metadata` JSONB), `documents`, `chunks`(출처·버전·모델·차원·`content_hash` 및 pgvector 임베딩)를 보관한다. `ai_usage_logs`(request_id UNIQUE, user_id, model, reserved_usd, actual_usd, input_tokens, output_tokens, status, created_at)와 `ai_prompt_logs`(request_id FK, task_type, system_prompt, user_prompt, response_id, created_at; 관리자·허용 테스트 전용 RLS)로 비용 예약·정산과 서비스 프롬프트 기록을 관리한다. `cases`는 합성·비식별 사례다. `recommendations`에 유사 사례 최대 5건·가중치와 개수 제한 없는 지원 후보를 구분해 근거 ID·모델·생성 시각을 저장한다. 본인만 조회하며 AI에 원본 학생부를 보내지 않는다.
- `admission_rules`는 학년도·학교·학과·전형·확인 요건과 원문·버전·위치·수집일·자료 유형을 저장한다. 검증되지 않은 모집요강을 추정해 채우지 않는다.
- 04 증분은 `0008_search.sql` → `0009_ai_budget.sql` 순서다. `ai_candidates`와 `ai_cases`는 학생 세션과 profile 동의가 필요하다. `save_recommendation`은 사용자·요청 ID로 한 번만 저장하고 근거별 외래키를 대조한다. `recommendation_items.slot`은 사례에만 부여한다. `documents.source_digest`는 현재 원천 지문과 같아야 한다. 비공개 `eeon_internal.chunk_links`가 출처별 조각과 기존 벡터를 연결한다. `ai_vector_ready`와 `ai_search` 양쪽에서 허용 범위를 다시 판정한다.
- `ai_reserve`와 `ai_finish`는 전용 서버 작업자만 실행한다. `operation_id`는 채팅과 질의 임베딩을 묶으며 각 유료 요청 ID는 다르다. outcome과 status를 분리해 실패 응답의 실제 비용도 기록할 수 있다. 원문 표 직접 조회 권한은 회수하고 `ai_prompt_export`에서 격리 여부·관리자·합성 작업을 재검사한다. [시험 지침](../supabase/README.md)
- `ai_budgets`에는 팀·지급 기간별 고유 키, 승인 한도, 예약 총액과 정산액을 USD 고정소수점으로 둔다. `ai_usage_logs`에 예산 FK와 동작 ID를 연결한다. 모델·임베딩 호출마다 고유 request_id를 쓴다. 예산 행을 먼저 잠그고 같은 ID는 기존 상태만 반환한다. 전체 예약액과 정산액에 새 상한을 더한 값이 승인액 이내일 때만 예약 후 커밋한다. 네트워크 호출은 잠금 해제 후 한 번만 한다. 정산 시 같은 예산 행과 요청을 잠그고 예약→정산 상태 변경은 한 번만 허용한다. 무응답·비용 미상은 미정산 예약액으로 유지한다. 예산 초과 또는 단가 불명 시 새 호출을 막는다.
- `ai_prompt_logs`에는 지시문 버전·작업 ID·순서·전송한 합성 메시지와 요청 ID를 함께 연결한다. 여러 메시지를 한 문자열로 뭉개지 않는다. 허용된 합성 테스트 외에는 원문 저장을 금지한다.
- `plans`, `tasks`(원본 연계용 `source_opportunity_id`, `source_resource_id` nullable FK 포함), `study_logs`, `reports`는 학생별 목표·수시/정시 계획·시험일·학습 시간·성취 추이·피드백을 관리한다. 완료 기록으로 진행률을 계산한다.

## 06–07 매칭·상담

`matches(match_id, student_id, mentor_id, subject, lesson_type, starts_at, ends_at, status)`에 `starts_at < ends_at`을 강제한다. 수락·승인 때 가용 시간과 검증 상태를 재검사한다. `student_id`와 `mentor_id`는 `profiles.user_id`를 참조한다.

- 학생 신청 requested → 멘토 수락 accepted → 관리자 승인 approved → 담당 멘토 수업 종료 completed. 멘토는 requested, 관리자는 accepted를 rejected로 변경한다. 양 당사자·관리자는 종료 전 활성 건을 cancelled로 변경한다. 종료 상태는 불변이다.
- 활성 신청의 학생·멘토·과목·시간 조합은 유일하다. accepted·approved에 대해 학생과 멘토 각각 `btree_gist` 제외 제약으로 반개구간 `[starts_at, ends_at)` 중첩을 차단한다.
- 승인과 `lessons(lesson_id, match_id UNIQUE)` 생성을 한 트랜잭션으로 처리한다. 취소 시 입장·쓰기·일정 노출을 차단한다. 수업 상태·일정은 매칭에서 조회한다.
- `messages`, `session_notes`, `files`, `assignments`, `submissions`, `feedback`, `reviews`(lesson_id UNIQUE, student_id, mentor_id, rating 1~5, comment), `blocks`(blocker_id, blocked_id, lesson_id)는 수업에 귀속된다. `lesson_id`로 당사자만 접근하며 양측 본인인증·멘토 검증·승인을 확인한다. completed는 당사자의 기록 조회, 담당 멘토의 과제 등록·평가·피드백, 해당 학생의 제출·과제 첨부와 수강 학생 본인의 후기 등록 1회를 허용한다. 후기는 서버가 수업 ID에서 양측을 결정한다. 공개용 뷰로 비식별 검토한 후기·평점만 노출하고 원본 ID·상담·수업 정보는 제외한다. 종료 후 새 화상 토큰과 일반 채팅은 차단한다. 파일 경로와 소속을 검사하고 만료되는 서명 URL을 발급한다.

- `feedback`은 제출별 고유 submission_id, 고정 feedback_id와 revision을 사용한다. 변경 전후 점수·평가자·수정 시각은 `feedback_revisions`의 UNIQUE(feedback_id,revision)로 보존한다. 리포트·계획에는 최신 버전 하나만 반영한다. 직접 수정과 중복 작업을 방지한다.

## 08–09 개인·운영

`mentor_activities`는 운영자가 완료 수업을 확인한 뒤 인증한다. `mentor_incentives`와 활동 인증은 확인한 activity_id별로 각각 한 번만 부여한다. 지급 변경 이력과 담당자를 남긴다. 게시글·댓글·반응·신고·자료오류신고는 `posts`, `comments`, `post_reactions`(UNIQUE(post_id, user_id)), `flags`, `data_error_reports`(target_type, target_id, reporter_id, reason, status, resolved_by)로 관리한다. 작성자만 편집하며 운영자는 신고를 검토하고 숨긴다. `resumes`, `payment_history`, `notifications`, `settings`, `tickets`는 본인 전용이며 문의 담당자는 배정 건을 열람한다.

운영자 메뉴는 이용·매칭 집계, 회원·멘토 검증, 상담·매칭 감독, `import_runs` 기반 데이터 관리, `announcements`·문의 관리다. `audit_logs`는 행위자·행동·대상·시각·결과와 열람 사유 코드를 추가 전용으로 기록한다. 예외적으로 신고·도움 요청 건에 배정된 담당자만 사유를 입력하고 제한된 함수로 해당 범위의 상담 기록을 확인한다. 배정·목적·유효기간 검사와 감사 기록이 실패하면 거부한다. 본문·연락처를 감사 로그에 남기지 않는다. `policy_reports`는 소수 집단을 숨긴 지역별 수요 예측·집계만 제공한다.
## 05 저장소

`0010_learning.sql`의 learning_action은 본인 프로필 행 잠금 후 성적·과제·계획을 처리한다. SQLite의 plans, learning_tasks, study_logs, completed_support와 동일한 API를 사용한다.
## 06 저장소

0011_matching.sql의 meeting_action과 슬롯 재검사 트리거. SQLite v6 match_details·reviews·audit_logs. 매칭별 수업 1건과 수업별 후기 1건을 보장한다.
## 07 저장소

0012_classroom.sql의 lesson_action과 SQLite v7. feedback_revisions의 최신 revision으로 일지·과제·리포트·후속 제안·계획을 읽는다. 제출당 평가와 과제당 제출은 하나다. 자료는 eeon-lessons 비공개 버킷 또는 격리된 SQLite BLOB이고 메모는 담당 멘토만 조회한다.
## 08 저장소

0013_social.sql의 social_action과 SQLite v8. 수업 한 건에 활동 인증 한 건, 인센티브 변경분마다 한 행. 게시글·댓글 일반 조회에서 원본 사용자 ID 대신 별칭만 사용한다. 실제 결제 코드와 송금 경로는 없다.
## 09 저장소

SQLite v9와 0014_operations.sql의 operator_action, catalog_job. 동일 매칭마다 하나인 수업과 인증에서 집계한다. 익명 집계본과 감사 기록은 분리하고 다운로드도 기록한다. SQL 적용용 review-09.sql과 롤백 tests/workflow.sql은 폐기용 환경에서 실행 대기 중이다.
## 10 통합 보완

- SQLite v10. 방과 사용자를 복합 키로 관리한다. 완료 수업의 기존 활동에만 빠진 보고 행을 보완하고 인증 시각을 만들지 않는다. 동일 버전 재진입과 시험용 재시드가 결제·활동 행을 중복 생성하지 않는다.
- [Supabase 0015](../supabase/migrations/0015_room_members.sql)는 수업별 잠금과 마지막 퇴장 확인, 참여 제한·상호 차단·정보 동의·환경 일치·자격을 공통으로 검사하는 멘토 목록을 추가한다. 홈과 탐색에 같은 조건을 적용한다. [전체 순서](../supabase/review-10.sql)와 [시험 절차](../supabase/README.md)를 참조한다.
- 앱이 받은 퇴장 이벤트만 집계한다. 프로세스 강제 종료나 오프라인 중 누락될 수 있다. 인증 분량은 운영자가 확인한 일정 길이이고 화상 접속 분량과 구분한다.
## 로컬 공개 목록의 저장 경계

공개 자료의 시연 저장소는 `public-rehearsal-이름.sqlite`, 일반 개발은 `public-demo.sqlite`이다. 예전 예시 저장소에 덮어쓰지 않는다. 자동 시험은 UUID별 독립 파일이다. `publication`에는 반영한 준비본의 변경 시각과 크기를, `current_sources`에는 현재 유효한 원천 ID 집합을 둔다. 이 두 테이블은 SQLite 로컬 목록에만 사용한다. 원천 해시·형식 검사 후 한 트랜잭션에서 여러 자료원과 현재 목록을 교체한다. 기존 찜과 일정이 가리키는 공고는 삭제하지 않는다. 철회된 자료는 새 추천·찜·저장 대상에서 제외한다. `funding-fields`는 원본 출처와 예시 공고 ID를 보관한 학과명 색인이다. 독립 공고 수에 합산하지 않는다. 운영 스키마 변경은 없다.
