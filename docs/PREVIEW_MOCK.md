# Vercel Preview에서 모의 인증 계정 5개 쓰기

바로 시연할 때는 이 PC의 [로컬 로그인](http://127.0.0.1:3180/login)에서 학생 A·B, 멘토 M·N, 운영자 O를 선택한다. 서버가 꺼져 있으면 [로컬 실행](../README.md#로컬-실행)을 따른다. 멘토 M은 심사 완료, N은 대기 상태로 시작한다.

Preview에서는 기존 Supabase 이메일·비밀번호로 로그인한다. 아래 설정은 휴대폰 확인만 모의 처리한다. 문자 발송, 실명 확인, 자동 동의, 멘토 자격 승인은 없다. 운영 데이터가 없는 **전용 시험 프로젝트**와 접근을 제한한 Preview에서만 사용한다.

## 1. Supabase에서 계정 준비

현재 연결된 Supabase가 시연 전용이면 그대로 쓴다. 선택 사항인 [조회 SQL](../supabase/preview-five-check.sql)로 개수만 확인할 수 있다. `production_profiles` 또는 `live_checks`가 0보다 크거나 다른 프로필이 있으면 여기서 멈춘다. 일반 가입 시 기본값이 production이므로 시연용으로 만든 계정도 포함될 수 있다. 임의로 삭제하거나 역할을 바꾸지 않는다. 첫 SQL은 프로젝트의 일반 가입 함수 권한과 DB 역할 설정을 변경하며 운영자 권한은 이 프로젝트 전체에 적용된다.

공개 가입을 끈다. 처음 만든 빈 프로젝트만 [마이그레이션](../supabase/migrations/) 0001부터 0016까지 [이 순서](../supabase/review-10.sql)로 먼저 적용한다. `\ir`는 psql 명령이므로 SQL Editor에서는 각 SQL 파일의 내용을 사용한다. 이미 적용한 마이그레이션은 다시 실행하지 않는다.

Authentication → Users에서 가상 계정 5개를 준비한다. 새로 만들 때는 이메일 확인 완료(Auto Confirm User)를 선택하고 각자 다른 비밀번호를 지정한다. 앱 기준 10~100자다. 다음은 이메일 예시이며 발급된 계정이 아니다.

| SQL 변수 순서 | 역할 | 이메일 예시 |
| --- | --- | --- |
| student_id | 학생 A | student-a@example.com |
| mentor_id_input | 멘토 M | mentor-m@example.com |
| admin_id | 운영자 O | admin-o@example.com |
| student_b | 학생 B | student-b@example.com |
| mentor_b | 멘토 N | mentor-n@example.com |

## 2. SQL Editor에서 순서대로 실행

1. [preview-only.sql](../supabase/preview-only.sql)에서 다섯 변수의 `null`을 각각 작은따옴표로 감싼 Auth UID로 바꾼다. 예를 들어 `student_id uuid:='학생 A의 UID'`처럼 입력한다. 기존 시험 계정이 3개라면 첫 3개는 같은 UID를 유지한다. 기존 역할이 다르거나 다른 프로필이 섞이면 중단된다. 프로젝트에 역할 설정 권한이 필요하다.
2. [preview-mock.sql](../supabase/preview-mock.sql)을 실행하고 마지막 결과의 `PREVIEW_MOCK_KEY`를 Vercel 서버 변수로만 복사한다. 다시 실행하면 키가 교체된다. 비밀번호·UID·키를 저장소나 채팅에 올리지 않는다.
3. [preview-mock-five.sql](../supabase/preview-mock-five.sql)을 실행한다. 결과에서 student 2, mentor 2, admin 1과 만료 일시를 확인한다. 5명 모두 만 14세 이상으로 **7일 동안 모의 확인**된다. 이 파일만 다시 실행하면 5명 모두 해당 상태로 갱신된다.

### 첫 SQL에서 P0001 오류가 나면

다음 두 파일은 실행하지 않는다. 새 쿼리에서 [계정별 진단](../supabase/preview-five-diagnose.sql)의 `null::uuid` 다섯 곳을 같은 순서로 `'UID'::uuid`로 바꿔 실행한다. 첫 다섯 줄은 OK_NEW 또는 OK_EXISTING, 마지막 세 줄은 모두 0이어야 한다. 이 조회는 값을 바꾸지 않는다.

| 결과 | 조치 |
| --- | --- |
| UID_MISSING, UID_DUPLICATE | 누락을 채우고 다섯 명의 UID를 각각 다르게 입력한다. |
| AUTH_NOT_FOUND | Vercel과 같은 Supabase 프로젝트의 Authentication → Users에서 UID를 복사한다. |
| EMAIL_UNCONFIRMED | 가상 계정의 이메일 확인을 완료한다. 휴대폰 인증과 별개다. |
| ROLE_MISMATCH | 기존 역할에 맞게 변수 순서를 정정한다. |
| PRODUCTION_PROFILE, NOT_INVITED, OTHER_PROFILES 또는 LIVE_CHECKS가 0보다 큼 | 현재 다섯 계정만 있는 시연용 DB인지 점검한다. 실사용자나 운영 프로필이 섞여 있으면 중단한다. 기존 계정 삭제, 운영자 권한 부여, 검사 제거로 해결하지 않는다. |

## 3. Vercel에서 Preview 설정 후 새로 배포

대상은 팀 저장소의 `codex/preview-mock-identity` 브랜치다. Vercel 프로젝트 → Settings → Environment Variables → Add New에서 **Preview**를 선택하고 해당 브랜치로 제한한다. [Secret](https://vercel.com/docs/environment-variables/sensitive-environment-variables)으로 `PREVIEW_MOCK_KEY`를 추가한다. Value에는 64자리 값만 넣고 저장한다. `PREVIEW_MOCK_IDENTITY`는 Config로 추가하고 값은 `on`을 넣는다. 아래는 기존 변수까지 포함한 확인 목록이다. 꺾쇠 부분은 실제 값으로 교체한다. 주소는 링크 문법이나 따옴표 없이 입력한다.

```dotenv
APP_MODE=live
APP_URL=https://<이 브랜치의 Preview 도메인>
IDENTITY_POLICY=test_only
ISOLATED_TEST=confirmed
NEXT_PUBLIC_SUPABASE_URL=https://<시험 프로젝트>.supabase.co
TEST_SUPABASE_URL=https://<시험 프로젝트>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_<시험 프로젝트 공개 키>
LIVEKIT_URL=wss://<시험용 LiveKit 호스트>
TEST_LIVEKIT_URL=wss://<시험용 LiveKit 호스트>
PREVIEW_MOCK_IDENTITY=on
PREVIEW_MOCK_KEY=<두 번째 SQL이 반환한 64자리 값>
AI_MODE=off
PORTONE_APPROVED=no
```

Supabase 주소 두 개와 LiveKit 주소 두 개는 각각 완전히 일치해야 한다. 모의 인증에서는 외부 수업 토큰을 발급하지 않지만 기존 시험 환경 분리 검사에는 주소가 필요하다. `PREVIEW_MOCK_KEY`에 `NEXT_PUBLIC_`을 붙이지 않는다.

[Vercel 시스템 변수](https://vercel.com/docs/environment-variables/system-environment-variables) 자동 노출을 켠다. `VERCEL=1`, `VERCEL_ENV=preview`이고 `VERCEL_TARGET_ENV`가 있다면 `preview`여야 한다. 직접 흉내 내지 않는다. 배포마다 바뀌는 주소 대신 Deployments에서 해당 브랜치에 붙은 고정 주소를 APP_URL에 사용한다. 주소가 아직 없으면 첫 Preview 생성 후 확인해 설정하고 [다시 배포](https://vercel.com/docs/environment-variables)한다. Production 도메인을 변경할 필요가 없다.

## 4. 동작 확인과 해제

- 새 배포의 브랜치와 커밋을 확인하고 로그인한다. 상단에 **시험 계정 · 모의 인증**이 표시된다. 학생·멘토는 내 정보 → 모의 확인 → 동의 관리 → 프로필 저장·이용 → 동의하기를 거쳐 프로필을 입력한다. 멘토 심사와 수업 동의는 별도다. 운영자는 관리 화면을 사용한다.
- 세 번째 SQL을 생략했거나 만료되면 학생·멘토가 내 정보에서 가상 생년월일(예시 `2010-01-01`)로 모의 확인할 수 있다. 만 14세 미만은 보호자 확인 전까지 제한된다. 실제 생년월일은 입력하지 않는다.
- 로그인 직후 격리 오류가 나면 시험 프로젝트, 초대 UID, PostgREST 역할 설정 반영 여부를 점검한다. 모의 인증 설정 오류라면 두 번째 SQL의 최신 키와 새 배포의 변수를 대조한다. 포트원 화면이 보이면 배포 브랜치와 Preview 설정을 확인한다.
- 종료 시 [preview-mock-disable.sql](../supabase/preview-mock-disable.sql)로 모든 이전 키와 모의 기록을 무효화하고 `PREVIEW_MOCK_IDENTITY=off`로 바꿔 키를 제거한 뒤 재배포한다. 기존 포트원 이력과 계정은 유지된다. 승인된 포트원 시험 채널을 쓸 때는 `PORTONE_APPROVED=yes`, `PORTONE_STORE_ID`, `PORTONE_CHANNEL_KEY`, `PORTONE_API_SECRET`, `SUPABASE_SECRET_KEY`, HTTPS 앱 주소가 필요하다. 연동 실패 시 자동으로 모의 확인되지는 않는다.
