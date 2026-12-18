# 01 검토용 SQL

03 증분: 0006 이후 같은 격리 대상에서 `psql -X -v ON_ERROR_STOP=1 -1 -d eeon_disposable -f supabase/migrations/0007_catalog.sql`을 한 번 적용한다. [CLI 사용법](../data/README.md)을 따른다. 실DB에는 적용하지 않았다. 기존 공고의 원천 매핑은 자동 추정하지 않으므로 기존 행과 새 키 충돌을 먼저 검토한다.

02 증분: 아래 01 묶음 성공 후 같은 격리 대상에서 `psql -X -v ON_ERROR_STOP=1 -1 -d eeon_disposable -f supabase/migrations/0006_members.sql`을 한 번 적용한다. `review.sql`은 01 전용으로 유지한다. 전체 이력 적용 후 `tests/access.sql` 및 `tests/members.sql`을 각각 롤백 방식으로 확인한다. 로컬 결과는 SQL 실행 증거가 아니다.

실DB용 자동 실행 스크립트가 아니다. 팀이 별도 빈 Supabase 시험 프로젝트에서 Auth·Storage 및 `auth.uid()`, `anon`/`authenticated`, `vector`, `btree_gist`, storage.objects 정책 생성 권한을 확인한다. 기존 테이블·버킷과 이름 충돌, 확장 위치(public 또는 extensions), 기존 광역 권한을 검토하고 백업한다. 기존 객체를 DROP하거나 데이터를 초기화하지 않는다. 같은 이름의 기존 앱 스키마에 덮어쓰지 말고 별도 증분 마이그레이션으로 조정한다.

1. 프로젝트 루트에서 **시험 대상만** 지정한 psql로 `psql -X -d eeon_disposable -f supabase/review.sql`. `review.sql`은 상대 include를 사용하는 psql 진입점이다. 0001 기반·근거 → 0002 관계·인덱스·기본 거부 → 0003 RLS·Storage → 0004 전이·검증 RPC → 0005 비용·이력 순으로 한 트랜잭션에서 한 번만 적용한다. 별도 파일 적용과 중복 실행하지 않는다. SQL 편집기는 `\ir` 대신 해당 파일 본문을 순서대로 BEGIN/COMMIT 사이에 넣는다. 적용 전후 기존 시험 레코드 ID·건수와 정책을 대조한다.
2. 같은 격리 DB에서 `psql -X -d eeon_disposable -f supabase/tests/access.sql`. 가상 auth.users를 만들고 authenticated 역할·사용자별 JWT sub를 바꿔 직접 SELECT/INSERT/UPDATE/DELETE와 역할 변경, 신청·승인을 검사한 뒤 롤백한다. 일반 앱 요청은 공개 키와 사용자 세션만 사용한다. eeon_internal은 API 노출 스키마에 추가하지 않는다. 예산 함수는 별도 신뢰 작업자 전용이며 `new` 때만 예약 커밋 뒤 호출 가능하다. 시험 프로젝트 허용 설정은 기본 비활성이다.
3. 현재 PostgreSQL 실행 미확인. `storage.objects`의 RLS는 Supabase 기본 활성 상태가 필요하며 소유권 없는 계정으로 ALTER하지 않는다. 기본 정책 외 다른 버킷의 권한과 파일 업로드·서명 만료는 별도 검증한다. 파일 상한 10 MiB, PDF/PNG/JPEG, 지역 집계 10명 이상은 보수적 초기 기준으로 팀 검토 대상이다.

## 04까지 격리 검증하는 순서

PostgreSQL 15 이상과 pgvector를 포함한 폐기 가능한 Supabase 시험 프로젝트 전용이다. 현재 적용 이력과 기존 시험 자료의 행 수·식별자를 먼저 확인한다. 아래 절차는 실행 대기 상태다.

- 새 격리 대상은 `psql -X -d eeon_disposable -f supabase/review-04.sql` 한 번으로 0001~0009를 적용한다. 01 전용 묶음과 중복 실행하지 않는다. 0007까지 적용됐다면 `psql -X -v ON_ERROR_STOP=1 -1 -d eeon_disposable -f supabase/migrations/0008_search.sql -f supabase/migrations/0009_ai_budget.sql`만 사용한다. 앞선 버전이라면 빠진 증분부터 순서대로 적용한다. SQL 편집기는 마이그레이션 본문만 BEGIN/COMMIT 안에서 실행한다. `\ir`, `\set`, `\gset`은 psql 전용이다.
- 전후 기존 행과 확장·RLS·인덱스·함수 권한을 대조한다. 시험 계정과 역할 전환이 허용된 격리 대상에서만 `psql -X -v ON_ERROR_STOP=1 -d eeon_disposable -f supabase/tests/access.sql -f supabase/tests/members.sql -f supabase/tests/ai.sql`을 사용한다. 세 시험은 각자 롤백한다. access는 authenticated 학생의 본인/타인 직접 DML과 원본 유지, members는 동의와 철회, ai는 합성 벡터 1536차원, 조건 제외, 재사용, 저장 중복, 작업자 예약·정산·격리 내보내기를 검사한다.
- 별도 두 DB 세션에서 동일 시험 예산 1 USD, 서로 다른 요청 ID로 `ai_reserve`를 0.70씩 호출한다. 첫 트랜잭션을 잠시 열어 두었다가 커밋한다. 둘째 요청이 대기 후 차단되고 합계 0.70·로그 1개인지 대조한다. 동일 ID 재요청과 비용 미상·재정산을 확인한다. 이는 로컬 SQLite 동시성 시험과 별도로 필요한 증빙이다.
- `eeon_internal`은 API에 노출하지 않는다. 서비스 역할은 서버 전용이고 사용자 세션의 RPC에서 예산 함수나 원문 표를 읽을 수 없어야 한다. `eeon.isolated_test`를 운영 DB에 설정하지 않는다.
## 09까지의 격리 검증

새 폐기용 Supabase에서만 `psql -X -d eeon_disposable -f supabase/review-09.sql`로 0001~0014를 순서대로 한 번 적용한다. 이전 묶음과 중복 실행하지 않는다. 0009까지 사용한 대상은 이후 증분만 순서대로 적용한다. 0012의 제출당 1건 제약을 적용하기 전에 기존 과제별 중복 제출은 원자료를 보존한 상태에서 조사한다. 현재 workflow.sql은 10단계 증분까지 적용한 뒤 실행한다. 전체 롤백 명령은 아래 10단계를 참조한다. 로컬에서 SQL은 실행하지 않았다.
## 10 전체 검증 대상

전체 앱의 새 격리 시험 대상에서는 위 단계별 묶음 대신 다음 한 묶음만 선택한다. 시험 DB 별칭은 예시다. 0014까지 적용된 별도 시험 대상에는 0015만 한 번 적용한다. 앱의 실제 DB나 기존 데이터에 적용한 기록은 없다.

```powershell
psql -X -v ON_ERROR_STOP=1 -d eeon_disposable -f supabase/review-10.sql
psql -X -v ON_ERROR_STOP=1 -d eeon_disposable -f supabase/tests/access.sql -f supabase/tests/members.sql -f supabase/tests/ai.sql -f supabase/tests/workflow.sql
```

0015에서 입장자별 상태와 마지막 퇴장을 분리하고 홈·탐색·차단·운영 제한에 같은 멘토 노출 조건을 쓴다. `workflow.sql`은 0015를 전제로 한다. 개별 시험은 롤백한다. 마이그레이션 자체는 커밋되므로 백업·권한·확장을 확인한 폐기용 프로젝트에서만 실행한다. PostgreSQL과 pgvector에서의 실제 성공은 아직 확인하지 않았다.
