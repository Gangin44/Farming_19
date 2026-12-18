import {test,expect,type Page} from '@playwright/test';

const click=(page:Page,name:string)=>page.getByRole('button',{name,exact:true}).click();
async function signup(page:Page,role:'student'|'mentor'){
 await page.goto('/signup');
 await page.getByLabel('가입 유형').selectOption(role);
 await page.getByRole('checkbox').check();
 await page.getByLabel('이메일').fill(crypto.randomUUID()+'@example.invalid');
 await page.getByLabel('비밀번호').fill('Local-signup-12345');
 await click(page,'동의하고 다음으로');
 await page.getByLabel('가상 생년월일').fill(role==='student'?'2010-01-01':'2006-01-01');
 await click(page,'모의 인증 확인');
 if(role==='student'){
  for(const [key,value] of Object.entries({학년:'고1',지역:'가상시 새봄구',관심:'코딩',성취도:'기초',목표:'웹 개발',지원:'학습'}))
   await page.getByLabel(key).fill(value);
 }else{
  for(const [key,value] of Object.entries({전공:'수학지도 시연',과목:'수학',경험:'함수 지도',소개:'수학의 기초를 함께 다져요.'}))
   await page.getByLabel(key).fill(value);
  await page.getByLabel('수업 방식').selectOption('온라인');
  await page.getByRole('checkbox',{name:'화'}).check();
  await page.getByLabel('화요일 시작').fill('13:00');await page.getByLabel('화요일 종료').fill('18:00');
 }
 await click(page,'가입 완료');await page.getByRole('link',{name:'홈으로'}).click();
 await expect(page).toHaveURL(role==='student'?/\/home$/:/\/mentor$/);
 await page.goto('/me');
 const consent=page.locator('.consent').filter({hasText:'상담·수업'});
 await consent.getByRole('button',{name:'동의하기'}).click();
 await expect(consent).toContainText('이용 가능');
}

test('10 시연 리허설 · 세 브라우저에서 화면 조작만으로 수업과 활동 인증',async({browser,baseURL})=>{
 test.setTimeout(125000);
 const pages=await Promise.all([375,1280,1280].map(width=>browser.newPage({baseURL,viewport:{width,height:840},locale:'ko-KR'})));
 const [a,m,o]=pages;
 try{
  await signup(a,'student');await signup(m,'mentor');
  await o.goto('/login');await click(o,'운영자 O');await click(o,'닫기');
  const count=async(label:string)=>{
   const field=o.locator('.metrics div').filter({hasText:label}).locator('dd');
   return Number.parseInt((await field.innerText()).replaceAll(',',''));
  };
  const before=await count('활동 인증');
  await o.goto('/admin/members');
  const verify=o.locator('#verify article').filter({hasText:'수학지도 시연'});
  await verify.getByRole('button',{name:'자격 승인'}).click();await expect(verify).toHaveCount(0);

  await a.goto('/analysis');
  await a.getByLabel('진로 고민').fill('웹 개발과 수학');await click(a,'분석 갱신');
  await expect(a.getByText('관심 분야와 성향을 반영했어요.')).toBeVisible();
  await a.getByLabel('학습일').fill('2026-12-17');await a.getByLabel('학습 시간(분)').fill('50');
  await a.getByLabel('성적(선택)').fill('60');await click(a,'풀이 결과 저장');
  await expect(a.getByRole('button',{name:/60점 정정/})).toBeVisible();
  await a.goto('/recommendations');await expect(a.locator('.recChosen h2')).toHaveText('웹 개발');
  await a.getByRole('link',{name:/디지털 진로 장학금/}).first().click();
  await a.getByRole('button',{name:/찜하기/}).click();await expect(a.getByRole('button',{name:/찜 해제/})).toBeVisible();
  await a.getByLabel('활동 날짜').fill('2027-01-03');await a.getByLabel('로드맵 단계').selectOption('3');
  await click(a,'일정·로드맵에 담기');await expect(a.getByText('활동을 저장했어요.')).toBeVisible();
  await a.goto('/roadmap');await a.getByLabel('집중 과목').fill('수학');
  await a.getByLabel('주당 학습 시간').fill('1');await a.getByLabel('목표 점수').fill('90');
  await click(a,'기준과 변경 계획 비교');await click(a,'변경 계획으로 로드맵 생성');
  await expect(a.getByText(/로드맵을 저장했어요/)).toBeVisible();
  await a.getByRole('button',{name:'활동 완료',exact:true}).first().click();await expect(a.getByText('17%',{exact:true})).toBeVisible();

  await a.goto('/mentors');await a.getByLabel('전공').fill('수학지도 시연');await click(a,'멘토 찾기');
  const mentor=a.locator('details').filter({hasText:'수학지도 시연'});
  await mentor.locator('summary').click();
  await mentor.getByLabel('학습 내용').fill('함수와 웹 개발 실습');
  await mentor.getByLabel('수업 날짜').fill('2031-01-07');
  await mentor.getByLabel('시작').fill('14:00');await mentor.getByLabel('종료').fill('15:00');
  await click(a,'수업 신청');await expect(a.getByText('신청을 보냈어요.')).toBeVisible();
  await m.goto('/mentor/requests');await click(m,'수락');await expect(m.getByText(/운영자 승인 대기/)).toBeVisible();
  await o.goto('/admin/matches');
  const application=o.locator('article').filter({hasText:'함수와 웹 개발 실습'});
  await application.getByRole('button',{name:'승인',exact:true}).click();await expect(application).toContainText('승인 완료');
  for(const [index,p] of [a,m].entries()){
   await p.goto(index?'/mentor/lessons':'/lessons');
   await p.getByRole('link',{name:'수업 열기'}).click();await click(p,'모의 수업 입장');
   await expect(p.getByRole('button',{name:'수업 나가기'})).toBeVisible();
  }
  await m.getByLabel('메시지',{exact:true}).fill('직선 위 두 점을 찾아보세요.');await click(m,'메시지 보내기');
  await expect(a.getByRole('log')).toContainText('직선 위 두 점');
  await m.getByText('새 과제 등록').click();await m.getByLabel('과제 내용').fill('일차함수 그래프');
  await m.getByLabel('제출 기한').fill('2031-01-07T17:00');await click(m,'과제 등록');
  await a.getByLabel('제출 내용').fill('기울기와 절편을 구했어요.');await click(a,'과제 제출');
  await expect(m.getByText(/제출 완료 · 기울기/)).toBeVisible();
  await m.getByLabel('점수',{exact:true}).fill('75');await m.getByLabel('이해도').selectOption('이해');
  await m.getByLabel('지도 의견').fill('두 점 사이의 기울기를 구해 보세요.');await click(m,'평가 저장');
  await expect(a.getByText(/평가 75점/)).toBeVisible();await m.getByText('평가 정정',{exact:true}).click();
  await m.getByLabel('점수',{exact:true}).fill('73');await m.getByLabel('이해도').selectOption('응용');await click(m,'정정 저장');
  await expect(a.getByText(/평가 73점/)).toBeVisible();
  for(const p of [a,m])await click(p,'수업 나가기');
  await m.goto('/mentor/lessons');await click(m,'수업 완료');await expect(m.getByText('수업 완료 처리를 마쳤어요.')).toBeVisible();
  await a.goto('/reports');await expect(a.getByText('13점 올랐어요')).toBeVisible();
  await click(a,'AI 피드백과 재추천');await expect(a.getByText(/AI 미사용 · 조건 기반/)).toBeVisible();
  await m.goto('/mentor/activities');await m.getByLabel('활동 구분').selectOption('교육봉사');await click(m,'인증 요청');
  await expect(m.getByText('운영자 확인 대기')).toBeVisible();
  await o.goto('/admin/members');
  const approve=o.locator('#certify article').filter({hasText:'교육봉사 60분'}).getByRole('button',{name:'활동 인증 승인'});
  await approve.click();await expect(approve).toHaveCount(0);
  await m.reload();await m.getByRole('link',{name:'인증서 열기'}).click();
  await expect(m.getByText('모의 멘토 활동 인증서')).toBeVisible();
  await o.goto('/admin');expect(await count('활동 인증')).toBe(before+60);
 }finally{await Promise.all(pages.map(p=>p.close()))}
});
