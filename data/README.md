# 이어온 데이터 준비와 수집 기준

## 1. 키 없이 시연하기

`data/examples/`의 네 파일은 **합성 자료**다. 화면·보고서에 가상 자료임을 표시하고 `example.invalid` 링크와 실제 신청을 비활성화한다.

| 표준 파일명 | 예시와 확인할 동작 |
|---|---|
| [opportunities.csv](examples/opportunities.csv) | 교육·복지 공고 6건. 대상과 접수 상태를 구분한다. |
| [cases.csv](examples/cases.csv) | 8개 직군 9사례. 본인과 중복을 제외한 유사 사례 최대 5건과 근거를 표시한다. |
| [resources.csv](examples/resources.csv) | 기관, 지역집계, 학습자료, 학과를 각각 검색·분류한다. |
| [admissions.csv](examples/admissions.csv) | 가상 전형 2건. 학년도·학교·학과·전형에 맞는 근거만 비교한다. 교과 프로젝트만 제출한 사례와 수학 응시 기록만 있는 사례의 결과가 달라야 한다. |

테스트에서만 서울 기준 **2026-12-18, 가상시 새봄구 고1**로 고정한다. O01은 진로 계획 제출 조건, O02는 오늘 마감, O03은 마감, O04는 학년 불일치, O05는 확인 필요, O06은 접수 예정으로 구분한다. 두 번 적재해도 예시 공고 6건, 실제 공고 0건이다. 서비스에서는 현재 시각을 쓴다.

## 2. 실제 자료 넣기

- 파일은 공개·이용 조건을 확인한 뒤 예시의 첫 줄과 동일한 UTF-8 CSV로 변환해 `data/inbox/`에 같은 파일명으로 둔다. 기관 원본을 직접 읽는 수집기는 표준 CSV와 입력 경로를 구분한다. 사례는 재사용 허가를 받은 비식별 자료만 쓴다. 개인 기록·키·수집 원본을 Git·공개 폴더·프롬프트·제출물에 넣지 않는다.
- `source_mode`는 합성 `demo`, 실제 파일 `file`, 실제 API `api`다. 실제 적재 시 예시 ID와 가상 주소를 거부한다. 초1~고3은 1~12, 점수는 0~100, 관심사는 `|`로 구분한다. 대학 학기는 별도 보존한다. 날짜는 `YYYY-MM-DD`, 집계월은 `YYYY-MM`이다. 원문 마감 시각을 우선하고 빈칸은 미확인으로 둔다.
- `resources.kind`는 기관·지역집계·학습자료·학과·직업·대학·자격 7종이다. 연도·단위·캠퍼스 등 추가 속성은 `metadata`에 보존한다. `admissions.csv` 열은 `source_mode,provider,external_id,admission_year,school,major,track,criterion,source_url,collected_on` 순서다. **별도 `admission_rules`**에 넣는다. [대입정보포털 어디가](https://www.adiga.kr/)에서 학교를 찾고 해당 대학 입학처의 해당 학년도 최종 모집요강과 정정 공지를 확인한다. 원문 URL·근거 위치·버전을 남긴다. 근거가 없으면 요건을 미확인으로 표시하고 합격률을 추정하지 않는다.

## 3. 공식 명세와 수집기 구현

**2026-12-18 22:08 KST · 이어온 API 사전 점검 1.0**에서 팀 PC로 아래 11개 자료원에 GET 요청 16건을 보냈고, 모두 HTTP 200과 예상한 표본 필드를 확인했다. 아래 조회 조건은 당시 요청을 재현하는 예시다. 전체 수집 시에는 페이지·학교·연도와 상세 ID를 실제 데이터에 맞춰 변경한다. 이 기록은 CSV, DB 적재, 중복 제거, 1,000건 목표 및 273개 기능의 검증 결과에 산입하지 않는다.

03에서는 아래 경로의 대소문자를 그대로 사용한다. 구현한 수집기로도 소량 조회를 먼저 검증한다. HTTP 상태와 기관의 결과 코드, 실제 레코드 및 필수값을 확인하고 인증 실패·호출량 제한·0건·형식 변경을 각각 구분한다. 추가 기능은 최신 명세와 권한을 확인한다.

`DATA_GO_KR_SERVICE_KEY`는 공공데이터포털의 디코딩된 키를 사용한다. 서버에서 `apis.data.go.kr` 및 `api.odcloud.kr`에만 `serviceKey`로 전달한다. 쿼리 이름과 원본 값을 `URLSearchParams`로 한 번 인코딩한다. `api.socialservice.or.kr:444`에는 어떤 인증키도 보내지 않는다. [커리어넷](https://www.career.go.kr/cnet/front/openapi/openApiUseGuideCenter.do)은 별도 가입·신청·승인 후 `CAREERNET_API_KEY`를 사용한다. 키는 서버의 `.env.local`에 두고 인증 쿼리가 든 URL은 로그·오류·출처에서 제거한다. HTTPS로만 키를 보낸다.

서버 CLI 또는 권한을 확인한 관리자 재수집 작업에서 XML·CSV 전용 파서로 검증하고 DB에 적재한다. 화면은 저장된 자료를 조회한다. 실패하면 직전 정상본을 유지한다. 권한·명세·실자료가 없으면 `docs/coverage.md`에 해당 항목, 확인 경로와 차단 사유를 남긴다.

### 점검을 통과한 GET 요청

각 행의 주소에 아래 조건을 쿼리로 붙인다. 인증키는 표에서 생략했다. 중괄호는 바로 앞 목록 응답에서 가져올 값이다. 직업은 `jobs[].job_cd`, 학과는 `dataSearch.content[].majorSeq`, 복지는 `servId`, 정부24는 `data[].서비스ID`를 사용한다.

| 자료원 · 기능 | HTTPS 주소 | 표본 조회 조건 |
|---|---|---|
| 커리어넷 직업 목록 | `https://www.career.go.kr/cnet/front/openapi/jobs.json` | `pageIndex=1` |
| 커리어넷 직업 상세 | `https://www.career.go.kr/cnet/front/openapi/job.json` | `seq={job_cd}` |
| 커리어넷 학과 목록 | `https://www.career.go.kr/cnet/openapi/getOpenApi` | `svcType=api&svcCode=MAJOR&gubun=univ_list&contentType=json&thisPage=1&perPage=1` |
| 커리어넷 학과 상세 | `https://www.career.go.kr/cnet/openapi/getOpenApi` | `svcType=api&svcCode=MAJOR_VIEW&gubun=univ_list&contentType=json&majorSeq={majorSeq}` |
| 15090532 중앙 복지 목록 | `https://apis.data.go.kr/B554287/NationalWelfareInformationsV001/NationalWelfarelistV001` | `pageNo=1&numOfRows=1&callTp=L&srchKeyCode=001` |
| 15090532 중앙 복지 상세 | `https://apis.data.go.kr/B554287/NationalWelfareInformationsV001/NationalWelfaredetailedV001` | `callTp=D&servId={servId}` |
| 15108347 지자체 복지 목록 | `https://apis.data.go.kr/B554287/LocalGovernmentWelfareInformations/LcgvWelfarelist` | `pageNo=1&numOfRows=1` |
| 15108347 지자체 복지 상세 | `https://apis.data.go.kr/B554287/LocalGovernmentWelfareInformations/LcgvWelfaredetailed` | `servId={servId}` |
| 15113968 정부24 목록 | `https://api.odcloud.kr/api/gov24/v3/serviceList` | `page=1&perPage=1&returnType=JSON` |
| 15113968 정부24 상세 | `https://api.odcloud.kr/api/gov24/v3/serviceDetail` | `page=1&perPage=1&returnType=JSON&cond[서비스ID::EQ]={서비스ID}` |
| 15109781 청소년상담복지센터 | `https://apis.data.go.kr/1383000/gmis/teenDscsnSrcnServiceV2/getTeenDscsnSrcnListV2` | `pageNo=1&numOfRows=1&type=xml` |
| 15158665 대학 정보 | `https://apis.data.go.kr/B340014/SchoolInfoService/getSchoolInfo` | `pageNo=1&numOfRows=1&svyYr=2023&schlKrnNm=가천대학교` |
| 15158666 개설 학과 | `https://apis.data.go.kr/B340014/SchoolMajorInfoService/getSchoolMajorInfo` | `pageNo=1&numOfRows=1&svyYr=2025&schlKrnNm=연세대학교` |
| 15158955 학과 코드 | `https://apis.data.go.kr/B340014/BasicInformationService_1/getUniversityMajorCode` | `pageNo=1&numOfRows=1&svyYr=2025&schlId=0000149` |
| 15158684 정원 내 신입생 경쟁률 | `https://apis.data.go.kr/B340014/StudentService/getComparisonInsideFixedNumberFreshmanCompetitionRate` | `pageNo=1&numOfRows=1&svyYr=2024&schlId=0000001` |
| 15057683 사회서비스 제공기관 · 키 없음 | `https://api.socialservice.or.kr:444/api/service/provider/providerList` | `pageNo=1&numOfRows=1` |

### 지원 공고와 기관

| 공식 자료 | 수집·매핑 기준 |
|---|---|
| 한국사회보장정보원 [중앙부처 15090532](https://www.data.go.kr/data/15090532/openapi.do) | XML. 기본 주소 `https://apis.data.go.kr/B554287/NationalWelfareInformationsV001`. `serviceKey`와 목록 `callTp=L`, `pageNo`, `numOfRows`(최대 500), `srchKeyCode`가 필요하다. 상세는 `callTp=D`, `servId`를 쓴다. |
| [지자체 15108347](https://www.data.go.kr/data/15108347/openapi.do) | XML. 기본 주소 `https://apis.data.go.kr/B554287/LocalGovernmentWelfareInformations`. 목록은 `serviceKey`에 선택 필터 `ctpvNm`·`sggNm`, 상세는 `serviceKey`·`servId`. `servNm`은 서비스명, `enfcBgngYmd`·`enfcEndYmd`는 시행 기간이다. 신청 기간은 별도 확인한다. [서울시 목록](https://data.seoul.go.kr/dataList/OA-23013/S/1/datasetView.do)은 서울 지역에 한정된다. |
| 행정안전부 [공공서비스 15113968](https://www.data.go.kr/data/15113968/openapi.do) | JSON/XML. `/gov24/v3/serviceList`와 `serviceDetail`을 `page`·`perPage`·`returnType`으로 수집해 서비스ID로 연결한다. 상세 조회는 [정부24 v3 명세](https://infuser.odcloud.kr/api/stages/44436/api-docs?1684891964110)에 따라 `serviceDetail`에 `cond[서비스ID::EQ]`를 전달하고 응답 ID의 일치를 검증한다. 별도 `supportConditions`는 이번 점검 범위 밖이다. 서비스명은 DB에서 검색한다. 신청기한·온라인신청사이트URL을 구분한다. |
| 한국장학재단 [고교 15116988](https://www.data.go.kr/data/15116988/fileData.do) · [대학 15028252](https://www.data.go.kr/data/15028252/fileData.do) | 월간 CSV. 운영기관명·상품명·모집시작일·모집종료일과 소득기준·성적기준·지원내역의 상세내용을 읽는다. 고교는 `학교구분`·`홈페이지주소`, 대학은 `대학구분`·`학과구분`·`홈페이지 주소`다. 기관 홈페이지와 신청 링크를 구분한다. 대학원 대상·대출·장학은 분리한다. |
| 성평등가족부 [청소년상담복지센터 15109781](https://www.data.go.kr/data/15109781/openapi.do) | JSON/XML. 기본 주소 `https://apis.data.go.kr/1383000/gmis/teenDscsnSrcnServiceV2`. `serviceKey`·`pageNo`·`numOfRows`·`type` 필수. 위치·운영시간·연락처를 기관 자료로 연결한다. |
| [사회서비스 제공기관 15057683](https://www.data.go.kr/data/15057683/openapi.do) · [종사자 수 15048217](https://www.data.go.kr/data/15048217/fileData.do) | 기관 XML은 위 444번 포트에서 키 없이 조회해 주소와 기관 식별 필드를 확인했다. 배포망에서도 포트 접근을 확인한다. 통계 CSV는 월·시도·시군구·시설구분별 종사자 수(명)로 출처를 표시한다. 모집 정원으로 환산하지 않는다. |

### 진로·진학과 학습

| 공식 자료 | 수집·매핑 기준 |
|---|---|
| 커리어넷 [직업백과](https://www.career.go.kr/cnet/front/openapi/jobCenter.do) · [학과정보](https://www.career.go.kr/cnet/front/openapi/openApiMajorCenter.do) | 서버에서 `apiKey`를 전달한다. `https://www.career.go.kr/cnet/front/openapi/jobs.json`의 `pageIndex`로 순회하고 `jobs[].job_cd`를 같은 경로 `job.json`의 `seq`로 쓴다. 학과는 `https://www.career.go.kr/cnet/openapi/getOpenApi`에 `svcType=api`·`svcCode=MAJOR`·학교 분류 `gubun`·`contentType=json`을 전달한다. `dataSearch.content`에서 `majorSeq`·`mClass`·`lClass`를 읽고 상세는 `MAJOR_VIEW`와 `majorSeq`를 쓴다. |
| 대교협 [대학 15158665](https://www.data.go.kr/data/15158665/openapi.do) · [개설학과 15158666](https://www.data.go.kr/data/15158666/openapi.do) | 두 API 모두 XML. `serviceKey`·`svyYr`·`schlKrnNm` 필수, `schlId` 선택. [전국대학 표준 CSV](https://www.data.go.kr/data/15107736/standard.do)의 기준연도·학교명을 초기 입력으로 쓰고 본분교·시도를 보존한다. |
| 대교협 [학과 코드 15158955](https://www.data.go.kr/data/15158955/openapi.do) · [학생 현황 15158684](https://www.data.go.kr/data/15158684/openapi.do) | XML. `serviceKey`와 함께 학교별 학과 코드 및 대학별 신입생 경쟁률에는 `svyYr`·`schlId`가 필요하다. 지역별 통계는 기능별 필수값을 확인한다. 코드의 앞자리 0을 유지한다. 조사연도별로 갱신하고 통계와 전형 요건을 구분한다. |
| 한국장학재단 [평균등록금 3071171](https://www.data.go.kr/data/3071171/fileData.do) | 연간 CSV. `대학명`·`지역별`·`평균등록금(원)`을 대학 자료로 연결한다. 분교·캠퍼스를 본교에 통합한 연간 평균으로 표시한다. |
| [국가자격 15003024](https://www.data.go.kr/data/15003024/openapi.do) · 기타 허가 자료 | 자격 API 공개 요청 주소가 HTTP이므로 HTTPS 확인 전에는 허가된 파일을 쓴다. 원안 그림 21의 복지·보건·교육 지역 지표와 KEDI·KICE·EBS 자료는 이용 허용 범위에서 `resources.csv`로 변환한다. 복제·임베딩 허가가 없으면 허용된 메타데이터와 링크만 쓴다. |

## 4. 중복 제거와 1,000건 목표 보고

1. 수집기가 원천별 고정 `dataset_id`를 부여한다. CSV 열을 추가할 필요는 없다. **원천 행**은 `(provider, dataset_id, external_id)`로 갱신한다. 장학재단의 ‘번호’는 연번이다. 영구 ID가 없으면 운영기관·상품·대상·모집 회차를 기준으로 식별하고 매핑을 보존한다. 마감 연장은 같은 회차의 변경이다.
2. **실제 사업·모집 회차**마다 `canonical_id`를 부여한다. 서로 다른 출처에 실린 같은 회차는 근거를 모두 연결해 한 번만 센다. 동일 여부가 불분명하면 검토 대기로 남긴다. `sources`에 기관·원문·이용 조건·버전·기준일·수집일을, `import_runs`에 성공·변경·중복·오류 건수를 남긴다.
3. 실적은 실제 파일·API에서 검증한 청소년 성장지원 정보의 고유 `canonical_id` 수다. 현재 학생·가구 대상과 진학 이후 활용할 대학 자료를 구분한다. 대학 재학생만 가능한 상품은 현재 학생용 신청 후보나 청소년 실적에 넣지 않는다. 단순 서비스 목록, 일반 콘텐츠, 사례, 통계, 전형 요건, 합성 행은 제외한다. 누적 고유 건수와 현재 신청 가능 건수(상시 포함), 확인 대기, 오류, 목표 부족분을 분리한다. **실제 수집 전에는 검증 0건, 목표까지 1,000건**으로 보고한다.

## 5. 확인 기록

팀의 연결 점검 기록 파일명은 `RESULT-2026-12-18T13-08-34-875Z.txt`이다. 점검기 결과와 03 수집기 실행 결과를 구분하고, 확인하지 않은 파일 형식이나 행 수를 추정해 기입하지 않는다.

`data/verification.csv`를 설치 뒤 `private/verification.csv`로 복사해 팀원별 확인 결과를 모은다. 접수 상태와 실제 호출 결과를 분리한다. 호출 결과는 미확인·성공·실패·차단·해당 없음으로 구분한다. 성공 시 날짜·형식·표본 수·노출해도 되는 증빙 위치만 적는다. 요청 URL이나 키·개인정보를 붙여 넣지 않는다. 파일은 내려받기 및 열 확인 결과를 기록한다. 이 표는 요청을 자동 실행하지 않는다.

## 6. 03 수집 CLI (저장소 루트, Node 24)

가상 O로 로그인한 로컬 demo에서만 `POST /api/demo/reimport`에 동일 Origin, JSON `{"dataset":"opportunities"}` 등 표준 이름을 전달해 예시를 다시 읽는다. 임의 경로/실자료는 거절한다. 변경 이력 검증은 원본을 수정하지 않고 `tests/unit/catalog.test.mjs`에서 별도 메모리 DB로 한다. `sample`의 학자금 `mapping_id`는 원본 조합으로 만든 external_id다. 추가 건은 `tools/providers/files.mjs`의 `fromFile` 결과에서 로컬로 대조한다. 검토 매핑에 `category`를 지정해 표준 9개 분류로 보완할 수 있다.

`npm run data -- demo`는 예시 네 파일을 메모리 SQLite에 각각 두 번 적재한다. 앱은 demo DB 초기화 때 같은 수집기로 적재한 뒤 DB만 조회한다. 자동 시험은 `artifacts/test-{UUID}.sqlite`로 격리한다. `npm run data -- status`는 호출 없는 초기 점검표다. 각 실행 결과의 approval(팀 확인), calls/transport(전송), validation(자료 검증), storage(DB 저장)를 별도로 기록한다. 승인 여부를 키 존재나 이전 팀 점검으로 추정하지 않는다.

1. 팀이 사용 허가와 기준일을 확인하고 `data/inbox/{ID}.json`을 만든다. 아래는 **형식 설명용**이며 승인 전에는 실행되지 않는다. 키는 JSON·인자에 넣지 않고 담당자가 서버 프로세스 환경에만 주입한다. CLI는 환경 파일을 자동으로 읽지 않는다. PowerShell에서는 `npm.cmd` 사용 가능.

```json
{"approved":false,"terms":"","asOf":"","version":"","maxCalls":2,"mapping":{}}
```

2. `npm run data -- sample 15113968` : 승인 자료원의 목록 1건과 해당 상세만 대조한다. `npm run data -- check 15113968` : 쓰기 없이 API 한 표본을 다시 검증하거나 파일 전체를 검사한다. API마다 ID를 바꿔 **개별** 실행한다. `sample`도 CSV의 열과 형식은 검사하고 첫 정규화 건의 식별자만 출력한다. 자동 재시도하지 않는다. 인증 실패 authentication, 호출 한도 quota, 빈 응답 empty, 상세 ID 불일치 join, 열 변경 columns, 미확인 권한 approval, 입력 없음 missing_input 등으로 분리한다.
3. `approved:true`는 이용조건 확인 후에만 설정한다. `terms`는 재사용 범위·출처 표기 의무, `asOf`는 YYYY-MM-DD, `version`은 발행 버전이다. `maxCalls`는 목록·상세 합산 상한이다. `15090532`, `15108347`, `15113968`, `15109781`, `15057683`은 위 표의 기능을 사용한다. `jobs`, `MAJOR`는 공식 안내 `url` 필수, `MAJOR`는 `gubun` 필수(예 `univ_list`). `15158665`·`15158666`은 `svyYr`와 `schlKrnNm`, `15158955`·`15158684`는 `svyYr`와 `schlId`를 **문자열**로 지정한다. 모든 학교·연도 조합은 각각 실행하며 한 번의 load는 지정한 조건 내 전체 페이지다. 필수값 미확인·0건·중복 페이지·상한 도달 시 저장하지 않는다.
4. 파일은 ID에 맞춰 `data/inbox/{ID}.csv`를 둔다. `15116988`, `15028252`, `3071171`은 기관 원본 CSV(`encoding`: `utf-8` 기본 또는 `euc-kr`, 등록금은 `year` 네 자리 문자열). 나머지는 `opportunities`, `resources`, `cases`, `admissions`의 예시 헤더와 같은 표준 CSV다. cases는 비식별 재사용 허가 자료만 받으며 JSON에 공식 `url`도 필요하다. 집계는 가구·명·개소·건 등을 행별로 분리하고 `period`, `unit`, `value`와 기관·지역·지표명을 보존한다. 추가 공개 메타데이터(학교, 수준, 교육장, 시설 유형 등)는 `mapping[external_id].metadata`에 둔다. 출처 허가가 없는 본문이나 개인 성적을 넣지 않는다.
5. 검토 매핑 `mapping`의 키는 원본 external_id다. 각 공고의 `program`(기관 간 공통 사업 코드), `round`(모집 회차), `audience`(youth/college), `verified:true`, `url`(공고 원문)을 담당자가 대조한다. 신청처 `apply_url`, `region`, `grade_min`, `grade_max`, `eligibility`, `benefit`, `contact`, `starts_on`, `ends_on` 또는 `continuous:true`는 원문 확인 시에만 보완한다. 기한에 시각이 있으면 UTC 또는 오프셋 포함 ISO 8601로 지정한다. 등록금·기관 홈페이지나 시행 기간을 신청처·접수 기간으로 대신하지 않는다. 학자금 합성 식별자는 운영기관명·상품명·대상·모집 시작일 조합이며 종료일 변경은 같은 회차다. 전형은 해당 대학 입학처 원문 verified, `year`, `school`, `office`(공식 호스트), `location`(쪽/표)이 모두 일치해야 한다.
6. **팀 승인 시험 프로젝트 전용**: 0007 적용 및 표본·형식 검증 뒤 전용 서버 환경 `EEON_IMPORT_URL`, `EEON_IMPORT_KEY`, `EEON_IMPORT_APPROVED=yes`를 설정한 담당자만 `npm run data -- load 15113968`처럼 한 자료원씩 실행한다. 처음 load 시 검토 전 공고는 공개·실적에서 제외한다. 실패 원인을 고친 뒤 같은 명령을 다시 실행한다. DB 연결 실패 시 `failure_recorded=false`를 별도 기록한다. `npm run data -- metrics`는 검증 누적·현재 접수 가능·대기·오류·목표 부족분을 계산한다. `sample`/`check`에는 DB 쓰기 권한이 필요 없다. 앱 서버에는 수집용 권한을 주지 않는다.
## 03·04 파일 검증과 추천 연결

- 3071171은 `encoding: "euc-kr"`와 `year: "2026"` 설정으로 확인했다. `평균등록금(원)`은 음수가 아닌 십진 문자열이다. 0은 그대로 보존하고 정수부의 올바른 세 자리 쉼표만 제거한다. 반올림 없이 `value`와 `metadata.original_amount`를 함께 유지한다. `sample`도 전체 파일의 오류를 검사한 뒤 표본 하나를 표시한다. `check`는 전체 매핑과 원천 ID 충돌을 확인한다.
- `valid`·`rejected`와 `amounts.decimal`·`amounts.zero`를 확인한다. 거절 시 `errors`에 헤더 제외 1부터 세는 레코드 번호와 `school_missing`, `region_missing`, `tuition_missing`, `tuition_format` 중 원인을 표시한다. 열 누락이나 파싱 실패는 파일 오류다. 정상행을 임의 보정하거나 일부만 적재하지 않는다. 원본 또는 출처 확인 전 `load`를 진행하지 않는다.
- 장학재단 학자금 파일의 형식 성공과 공고 검증은 별도다. 심사 전 공고는 추천하지 않는다. `mapping[external_id].embedding_allowed=true`를 이용 조건상 임베딩이 허용된 개별 자료에만 지정한다. 허용권을 회수하면 새 수집본에서 검색을 제외한다. 0008 이전 자료는 동일 원천의 정상 재수집 시 문서 생성 대상이 된다. 사례는 임베딩하지 않는다. 재사용 허용된 비식별 사례에 본인 연결이 필요한 경우 보호된 매핑의 `owner_id`(계정 UUID)를 내부 제외에만 쓴다. 제공되지 않은 연결은 추정하지 않는다. 사례의 성취도·관심·성향·목표는 일부 비어도 되며 학년·직군과 비교 항목 한 개 이상이 필요하다.
## 운영자 재수집과 지역 통계

승인된 운영자가 자료원 하나를 선택하면 0014의 import_jobs에 대기 작업 하나를 등록한다. 별도 승인된 수집 환경에서 `npm.cmd run data -- worker`가 한 건을 잠그고 기존 load와 같은 허용 목록, 메타데이터, 호출 제한과 저장 경로를 쓴다. 작업자가 중단되어 running이 유지되면 마지막 정상본과 실행 결과를 먼저 대조한다. 자동 재시도하지 않는다. 예시 모드에서는 합성 파일 네 종류만 다시 읽고, 공개 자료 모드에서는 준비된 로컬 목록을 다시 확인한다.

수요는 지역별 월간 매칭 신청 건수다. 공개 자료가 다음 달 같은 지역의 월 전체 매칭 처리 가능 건수를 나타낼 때만 unit을 건, metadata.metric을 monthly_match_capacity로 매핑한다. 시설 또는 인력에서 처리 능력을 임의 추산하지 않는다. 월별 참여 학생 10명 미만은 표시와 예측 모두 제외한다.
## 팀이 보관한 공개 자료로 로컬 시연

- `npm.cmd run data:public`은 [오프라인 준비 명령](../tools/prepare-public.mjs)이다. 네트워크 요청, 임베딩이나 운영 DB 접근 없이 `data/inbox`의 승인된 공개 파일을 검사한다. 장학재단 CSV 3종은 기존 번호와 인코딩 설정을 그대로 사용한다. 승인된 표준 opportunities, resources, admissions CSV도 읽을 수 있다. 원본과 승인 설정은 수정하지 않는다.
- 저장된 API 응답이 있을 때는 기존 자료원별 승인 설정 `자료원ID.json`과 `자료원ID.responses.json`을 쓴다. 후자는 `pages` 배열에 실제 목록 응답 본문을 페이지 순서대로, 필요한 경우 `details` 객체에 원본 ID별 상세 본문을 담는다. JSON은 응답 객체, XML은 문자열로 넣는다. 헤더, 키, 요청 주소, 로그나 개인 자료를 넣지 않는다. 빈 목록, 다른 ID의 상세, 출처 충돌, 승인·이용조건·버전 누락은 실패로 처리한다. 현재 폴더에는 이 형식의 실응답이 없다. 팀의 표본 조회 성공 이력과 명세 파일은 데이터 행으로 적재하지 않는다.
- 검사 결과는 `artifacts/catalog-public.json`에 한 번에 교체한다. 해당 파일과 SQLite DB, 원본, 승인 설정은 제출본에서 제외한다. `npm.cmd run demo -- stage`는 매번 준비 단계를 실행한다. 원본이 하나도 없으면 이전 준비본을 유지하며 공개 목록을 합성 값으로 채우지 않는다. 예전 예시 시연은 `npm.cmd run demo:examples -- stage`다.
- 공개 자료 화면에서 운영자의 재확인은 로컬 준비본만 다시 확인한다. 장학재단 자료의 모집 기간과 실제 신청 가능 여부는 다르다. 미심사 자료 검색·찜과 추천 후보 조건을 구분한다. [집계 및 시험 결과](../docs/03.md)를 참고한다.
