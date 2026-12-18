# 이어온 API 계약

## Preview 증분 (0016)

학생 `GET /api/opportunities`의 live 응답에서 `verified`와 `references`는 각각 필터 후 검증 공고·미심사 자료 수다. `total`은 두 목록의 합이며 실적 지표가 아니다. 검증 공고 우선, 30건 단위로 이어지고 `scope=school|college|all`을 지원한다. 미심사는 `referenceOnly:true, review:true, candidate:false`로 상세에서도 읽기 전용이며 saved/candidate/current 필터에서 제외한다. `POST /api/consultations`의 `funding`은 검증 근거와 분리한 장학재단 이력 카드다.


## 01 전송 규칙

`src/app/api/**/route.ts`에서 처리한다. 02부터 `/api` 접두사를 생략한다. `{match_id}`는 Next.js 폴더 `[match_id]`에 해당한다. 서버는 세션에서 사용자·역할을 확인하고 변경 요청의 Origin과 입력 형식을 검사한다. 비밀키·외부 AI 호출은 server-only다. demo는 같은 계약의 격리된 가상 데이터로 응답한다.

- 성공은 200 또는 생성 시 201과 `{"data":{}}`다. 목록은 `data.items`와 `data.next_cursor`를 쓰며 다음 페이지가 없으면 null이다.
- 오류는 `{"error":{"code":"time_conflict","message":"이미 예약된 시간입니다."}}` 형식이다. 400 invalid_input, 401 unauthenticated, 403 forbidden, 404 not_found, 409 duplicate / time_conflict / invalid_state, 429 rate_limited, 503 unavailable을 사용한다. 타인의 비공개 자원은 404로 응답한다.
- ID는 UUID, 시각은 UTC ISO 8601, 화면은 Asia/Seoul이다. `GET /api/health`는 인증 없이 `{"data":{"status":"ok","service":"eeon","mode":"demo"}}`를 반환한다. mode는 demo, live, 미설정·잘못된 값인 경우 unconfigured다. 외부 연동 상태는 별도로 점검한다. 키는 노출하지 않는다.

### 01 권한 확인 경로

- 로컬 전용 `POST /api/demo/session` JSON `{"account":"A"}` (A/B/M/N/O). 기존 세션은 폐기한다. live에는 이 경로가 없다. `GET /api/me`는 인증된 user_id와 role 및 아래 02의 본인 상태를 반환한다. `PATCH /api/me`로 역할 수정은 금지한다.
- `GET /api/student_records/{id}`와 `PATCH` (`{"goal":"..."}`)는 소유 학생 전용. 담당 멘토는 `GET`에 `?purpose=lesson&match_id={id}`를 붙여 승인·공유가 유효할 때 goal만 받는다. `GET /api/matches/{id}`는 당사자·운영자의 신청 상태와 history, 허용된 수업 참여자의 work를 반환한다. 아래 06 전이 POST는 `{}`로 호출한다.
- 변경은 APP_URL과 같은 Origin, application/json만 허용한다. 개인 응답은 private, no-store 및 X-Request-ID(UUID)를 사용한다. 로컬 재현은 [01 검증](01.md) 참고.

## 02 인증·프로필

- `signup`은 email/password/role(student 또는 mentor)/terms=true/version=v1, `login`은 email/password. 로그인 ID는 이메일이다. Google `oauth`와 이메일 링크는 `/auth/callback`에서 PKCE 교환 후 신규 사용자를 `enroll`(role/terms/version)로 보낸다. `find_id`·`reset_password`는 live에서 이메일 확인, demo에서 각각 복구 코드(code)와 code+email을 쓴다. `update_password`는 복구 확인 후 password를 받는다. live는 PKCE recovery 교환에 성공한 본인 세션과 10분 이내의 서버 서명 쿠키를 함께 검증한다. demo는 새 복구 요청이 이전 티켓을 무효화한다. `logout` 후 재인증이 필요하다.
- `GET /me`의 method, age_band, age_recheck_at, verification_status는 독립 상태다. history는 동의 시각·목적·버전·보호자 확인·철회 시각, allowed는 유효 목적 목록, profile은 profile 허용 시에만 반환한다. `consents`·`verify_guardian`·`withdraw_consent`는 purpose(profile/lesson/share_goal)와 version(v1)을 받는다. `verify_identity`는 로컬 demo에서 가상 birth(YYYY-MM-DD), 포트원에서 action(start/finish/cancel)을 받는다.
- [격리된 Preview 모의 인증](PREVIEW_MOCK.md)이 활성화되면 `GET /me`에 `previewMock: true`가 포함된다. 로그인한 초대 학생·멘토의 `POST /auth/verify_identity`는 `{"action":"mock","birth":"2010-01-01"}` 형식만 허용하며 성공 시 `{"verified":true,"method":"demo_mock"}`를 반환한다. 취소 시 요청을 보내지 않는다. 역할, UID, 인증 결과를 클라이언트가 지정할 수 없다.
- `PATCH /me`는 학생 grade/region/interests/achievement/goal/needs, `PUT /me/mentor_profile`은 major/subjects/experience/intro/style/slots([{day:월~일,start:HH:mm,end:HH:mm}]) 전체를 받는다. `GET /mentors`는 major/subject/day로 필터링한다. `src/lib/account.ts`가 공통 입력 규약이다.

- `POST /auth/{action}`은 signup, login, logout, verify_identity, find_id, reset_password, withdraw_consent를 처리한다. 가입 시 이메일·비밀번호·동의·역할을 받는다. 계정 찾기는 인증 채널로만 안내한다. SNS 인증은 Supabase Auth와 콜백을 사용한다.
- `GET /me`, `PATCH /me`는 내 정보·관심사·설정을 다룬다. `GET /mentors`는 과목·전공·시간으로 검증된 멘토와 평점을 검색한다. `PUT /me/mentor_profile`은 멘토 소개·가용 시간을 갱신한다. 검증 대상 정보 변경 시 재심사한다.

- `POST /consents`는 동의 범위·버전과 확인 참조를 검증한다. `POST /auth/verify_guardian`은 서버가 확인한 대리인 증빙과 사용자 연결을 대조한다. `POST /auth/verify_identity`는 서버에서 발급 결과와 대상·환경·유효기간·재사용 여부를 대조한다. 역할·연령·검증 완료 상태는 요청 본문을 신뢰하지 않는다. `GET /me`는 본인에게 필요한 연령·동의·확인 상태만 제공한다. 미확인·만료·철회 시 관련 기능을 정지한다.

## 03–05 지원·추천·학습

03: `/opportunities`는 q(공고명·제공처·혜택), category, grade(1~12), region, saved=1, candidate=1, cursor(0부터)를 지원한다. 기본 목록은 비후보도 상태와 함께 표시하고 신청 후보는 마감·예정·불일치·미확인을 제외한다. 상세에는 sources, questions, saved, status, candidate를 포함한다. `/resources`는 kind/dataset_id/region/subject/period/unit/q, `/admission_rules`는 admission_year/school/major/track을 지원한다. 목록은 30건 단위다.

학생 `POST /tasks`는 source_opportunity_id, day(한국 날짜), stage(1~5)를 받아 학생·공고별 한 활동을 갱신한다. `GET /tasks` day/stage 필터, `GET /notifications` 찜한 공고 변경, `POST /data_error_reports` target_type(opportunity/resource/admission_rule), target_id, reason(2~500자), 운영자 `GET /data_error_reports` 검토 목록. 접수처 열기와 찜·담기는 신청 완료가 아니다. demo 운영자 전용 `POST /demo/reimport`는 dataset에 예시 파일명(확장자 제외)만 받는다.

- `GET /opportunities`는 종류·학년·지역·검색어로 조회한다. `GET /opportunities/{opportunity_id}`는 근거·확인 사항·신청처를 반환한다. `PUT` 또는 `DELETE /bookmarks/{opportunity_id}`로 찜을 변경하고 `POST /data_error_reports`로 자료 오류를 신고한다.
- `POST /recommendations`에 grade, region, interests, needs를 보낸다. 본인 기록을 반영해 cases, opportunities, careers, majors, content, roadmap, source_ids를 반환한다. 유사 사례는 가중치를 포함해 최대 5건이며 공고는 제한 없이 페이지로 나눈다. 근거 ID를 검증하고 OpenRouter 생성 실패 시 검색 결과와 `fallback: true`를 표시한다.
- 04 공통 입력은 `grade`(초1~고3에 대응하는 정수 1~12 또는 null), `region`, `goals`·`interests`·`needs`(각 문자열 배열), `style`, `math_score`·`language_score`(0~100), `question`(500자 이내)이다. 생략한 프로필 항목은 현재 본인 값을 사용한다. `/consultations`는 `topic`과 비어 있지 않은 `question`이 필수다. `synthetic:true`나 임의 필드는 400이다. 학생과 profile 동의를 다시 검사한다. `request_id`(UUID)는 연결 중단 후 동일 요청에 재사용한다. `preview:true`는 과금과 저장을 생략한다.
- `cursor`는 0부터 시작하는 공고 오프셋, `limit`은 1~30(기본 12)이다. 응답의 `next_cursor` 문자열 또는 null, `total`은 지원 공고에만 해당한다. 2페이지 이후에는 추가 생성이 없다. `groups`는 유사도 합계와 사례, `evidence`는 source_id·기관·출처·기준일·버전·유형, `selected_ids`는 답변 근거다. `answer`·`plan`·`questions`·`subjects`·`universities`·`qualifications`를 함께 제공한다. `status`는 generated/off/unavailable/insufficient 중 하나이며 생성 성공 때만 `fallback:false`다. `response_id`는 성공한 생성 응답 식별자로 그 외에는 null이다.
- live 운영자 전용 `POST /ai/index`는 `{cursor}`로 문서 조각을 10개씩 처리하고 indexed/reused/no_terms/next_cursor를 반환한다. `POST /ai/prompts`는 격리 시험의 허용 관리자만 `{request_id}`로 해당 합성 작업을 JSON으로 내보낸다. 두 경로 모두 demo에서는 404다.
- `POST /consultations`는 근거 기반 AI 상담, `GET /home`은 요약·일정·알림, `GET /reports`는 성취 추이·다음 학습을 제공한다. `/student_records`, `/plans`, `/tasks`, `/study_logs`는 GET 목록·POST 등록·PATCH /{id} 수정이다. `POST /simulations`은 학습·진학 조건별 예상 경로를 비교한다.

- `GET /admission_rules`는 학년도·학교·학과·전형 필터로 원문과 버전을 제공한다. `POST /simulations`는 전형별 근거 ID와 준비 차이를 반환한다. 요강이 없으면 미확인을 반환한다.

## 06 매칭

학생이 `POST /matches`로 mentor_id, subject, starts_at, ends_at, lesson_type을 보낸다. student_id는 세션에서 결정한다. `GET /matches`는 본인 내역을 조회한다. `GET /calendar`는 승인 일정과 개인 일정을 병합한다.

| POST /matches/{match_id}/{action} | 주체 | 이전 상태 | 결과 |
|---|---|---|---|
| accept | 담당 mentor | requested | accepted |
| approve | admin | accepted | approved |
| reject | 담당 mentor / admin | 각각 requested / accepted | rejected |
| cancel | 당사자 또는 admin | requested, accepted, approved | cancelled |
| complete | 담당 mentor | approved | completed |

응답은 match_id, status, lesson_id를 포함한다. 승인 전 lesson_id는 null이며 승인 시 한 건만 생성한다. 멘토의 수업 개설·세부 설정 갱신(`06.15`)은 `PATCH /lessons/{lesson_id}`로 기존 승인 수업을 갱신하며 중복 일정을 만들지 않는다. 완료 수업의 후기·평점(`06.18`)은 `POST /lessons/{lesson_id}/reviews`로 등록한다. DB 중복·충돌 오류(409) 시 내역을 재조회한다.

- `GET /mentors/{mentor_id}/reviews`는 공개 가능한 비식별 후기·집계만 반환한다. 작성은 완료된 수업의 학생이 한 번만 가능하며 중복 등록은 409다.

## 07 수업

- 수업 관련 상대 경로는 `/lessons/{lesson_id}` 아래에 둔다. `/blocks`와 `/flags` 및 전체 경로로 쓴 `/lessons/...`에는 수업 경로를 중복해서 붙이지 않는다. 루트 GET은 수업·상담 기록을 반환한다. `POST /token`은 승인·양측 본인인증·멘토 검증 후 당사자에게 방 전용 단기 화상 토큰을 발급한다. `GET`·`POST /messages`로 채팅을 조회·저장하고 Realtime으로 갱신한다.
- `POST /files`는 서명 업로드, `GET /files/{file_id}`는 서명 다운로드다. `POST /notes`, `POST /assignments`, `POST /feedback`은 담당 멘토용이다. 학생은 `POST /assignments/{assignment_id}/submissions`로 제출한다. 평가는 학생부·계획·리포트에 반영한다. 수업 종료 후에도 해당 멘토의 과제 등록·평가와 학생의 제출 및 과제 전용 첨부를 허용한다. 참여자 차단(`07.16`)은 `POST /blocks`로 처리한다.

- 발급·자료·채팅은 ARCHITECTURE.md의 입장 허용표를 따른다. `PATCH /lessons/{lesson_id}/feedback/{feedback_id}`는 해당 수업 멘토의 수정만 받는다. 기존 revision 불일치 시 409, 성공 시 동일 ID와 증가한 revision을 반환한다. `GET /lessons/{lesson_id}/feedback/{feedback_id}/revisions`는 해당 평가 열람 권한만 허용한다. 제출별 중복 등록은 원본을 보존한다.

## 08–09 커뮤니티·운영

- `GET`·`POST /posts`, `PATCH`·`DELETE /posts/{post_id}`, `POST /posts/{post_id}/comments`, `PUT`·`DELETE /posts/{post_id}/reactions`(반응·취소), `POST /flags`로 참여·신고한다. `GET /resumes`, `GET /resumes/{resume_id}`는 본인 이력서 목록·상세다. `GET /mentor_activities`, `GET /payment_history`, `GET /notifications`, `GET /help`, `GET`·`POST /tickets`를 제공한다.
- admin 전용 `GET /admin/{resource}`는 dashboard, members, matches, imports, announcements, tickets, audit_logs, policy_reports를 지원한다. `PATCH /admin/mentors/{mentor_id}`로 검증하고 `POST /admin/imports`로 자료를 적재하며 `PATCH /admin/data_error_reports/{id}`로 자료 오류 신고를 처리한다. `PATCH /admin/mentor_activities/{id}`로 활동을 인증한다. 매칭은 06을 재사용한다. POST `/admin/flags/{flag_id}/review`는 배정된 담당자·유효한 사유·열람 기간을 확인하고 감사 기록을 남긴 뒤 필요한 부분만 반환한다. 일반 목록에 상담 원문을 넣지 않는다.
- `POST /mentor_activities`는 담당 멘토가 완료한 활동만 제출한다. `GET /mentor_activities/{id}/certificate`, `GET /me/incentives`는 본인의 승인된 내역만 반환한다. `PUT /admin/mentor_activities/{id}/incentive`는 중복 반영을 막고 담당자와 이력을 남긴다.
- `POST /admin/announcements`, `PATCH /admin/announcements/{id}`로 공지 작성·수정·노출을 제어한다. `GET /announcements`는 노출 대상의 공지만 반환한다. `PATCH /admin/tickets/{id}`는 배정 권한·답변 담당자를 확인하며 답변 시 문의자에게만 알린다.
- `PATCH /admin/flags/{flag_id}`는 배정된 운영자가 게시글·댓글 신고 처리와 숨김·복구를 수행한다. `GET /admin/policy_reports/{id}/download`는 소집단을 보호한 내보내기 파일을 제공한다. 상담 본문 검토는 별도 권한 경로를 쓴다.
## 05 구현 세부 계약

학생 세션과 profile 동의가 필요하다. GET /home·/reports에서 오늘·과목·상태·기준 관측치 차이를 반환한다. POST 및 PATCH /student_records에 goal/style/concern/notes, /study_logs에 subject/day/minutes/score/kind/reflection, /tasks에 title/day/stage/source_resource_id 또는 done을 사용한다. GET /tasks?all=1은 공고와 학습 활동을 통합한다. POST /simulations는 base·change, /plans는 목표와 전형·연도·학교·학과·과목·학습 시간·목표 점수·시험일을 받는다.
## 06 구현 세부 계약

GET mentors의 subject·major·lesson_type·starts_at·ends_at, GET mentors/{id}/reviews, POST matches의 request, GET matches·calendar, PATCH lessons/{id} title, POST lessons/{id}/reviews rating·comment, PATCH admin/mentors/{id} decision, PATCH admin/reviews/{id} 검토 문구. 신청의 상태 변경은 기존 경로를 공유한다.
## 07 구현 세부 계약

수업 아래 token·messages·notes·assignments·feedback·files와 journal(선택 일지 ID), events(인증된 Realtime 변경 알림), GET assignments, GET/POST exams, blocks, flags. 서명 URL로 PUT 후 GET, 최대 10MB PDF·PNG·JPEG. 서명 수명은 업로드 120초, 다운로드 30초, 격리된 자동 시험 다운로드 1.5초다. LiveKit 발급은 DB가 허가한 승인 상태 온라인 수업만, 방 삭제 지연 시 room_closed=false를 확인한다.
## 08 구현 세부 계약

기존 게시글·이력서·결제·문의·멘토 활동·인증 경로에 GET/PUT settings, POST auth/change_password, GET alerts, POST resumes (title, ids) 추가. 본인 기록으로 선택 항목을 구성한다. 공감순 상위 3건은 공개 목록에서만 구한다. 알림 설정은 받은 편지함의 노출에 적용하며 업무 이력은 보존한다.
## 09 구현 세부 계약

GET admin/dashboard의 start·end·region, GET admin/monitor, PATCH admin/members/{id}의 check·limit·release·recheck, PATCH admin/flags/{id}/decision, PATCH admin/tickets/{id}/assign. GET admin/policy_reports?period=YYYY-MM, POST 동일 경로로 집계본 저장 후 GET admin/policy_reports/{id}/download. 참여자 10명 하한은 지역별 공개와 예측에 모두 적용한다.
## 10 통합 보완

`POST /api/lessons/{lesson_id}/presence`는 참여자 세션으로 `state`의 `enter` 또는 `leave`를 보낸다. 같은 계정의 반복 이벤트는 중복 집계하지 않는다. 첫 입장 뒤 다른 참여자가 남아 있으면 `GET /api/admin/monitor`의 종료 시각은 비어 있다. 마지막 퇴장이나 수업 완료·취소 뒤 종료를 표시한다. `GET /api/home`과 `GET /api/mentors`에서 제한·차단된 멘토를 제외하며 공개 후기도 같은 조건으로 제한한다.
## 공개 파일을 연결한 로컬 demo

- `GET /api/opportunities`는 `scope=all|school|college`, `current=1`, `candidate=1`, `saved=1`을 기존 검색 조건과 조합한다. 30건 단위이며 `published`, `within_dates`, `verified`로 공개 목록, 기간 내 건수, 심사를 마친 청소년 공고 수를 구분한다. 학년·지역은 적합 상태 판정에 쓴다. 심사 대기와 마감도 검색할 수 있으나 신청 후보에는 포함하지 않는다. `metadata.topics`는 활동과의 관련성이다. 상세의 운영기관 홈페이지는 신청 URL과 분리한다.
- `POST /api/recommendations`의 `published=true` 응답은 대학별 `tuition` 원문 정밀도 문자열과 `year`, `region`, `schoolType`, `establishment`를 제공한다. `fieldMention=true`는 자료에 명칭이 있는 학과로, `exampleId`는 연결하는 공고다. 학교와 학과 사이의 개설 관계를 의미하지 않는다. `POST /api/plans`에서 공개 자료 근거는 선택한 학교·학과·학습자료와 정확히 일치하는 항목만 기록한다.
- 공개 자료 모드에서 운영자의 `POST /api/admin/imports`는 `dataset=public`인 로컬 준비본만 허용한다. 합성 파일 재적재는 거부한다. 실서비스의 수집 큐나 자격 조건을 변경하지 않는다.
### POST /api/consultations

학생용 상담에서 기존 topic, question, request_id와 선택적인 dialogue 객체를 받는다. 처음에는 빈 객체를 보내며 후속 요청은 직전 intent를 previous로, focus에 원천 UUID 최대 4개를 전달한다. 서버가 접근 가능한 원천만 다시 선택한다. 대화 요청에는 intent, message, next, suggestions, 근거 cards, focus, link, action, generated, unavailable, request_id를 돌려준다. 입력 문장과 대화 이력은 외부 모델에 전달하지 않는다. dialogue가 없는 기존 상담 계약은 유지한다.
