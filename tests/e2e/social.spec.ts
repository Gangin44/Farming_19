import {test,expect} from '@playwright/test';
import {flow,verifyMentor,makeLesson} from '../flow';
for(const width of [375,1280])test('08 '+width+' 게시판 집계·사적 이력·계정 변경·교육봉사 인증',async({browser,baseURL})=>{
 test.setTimeout(55000);
 const pages=await Promise.all(Array.from({length:4},()=>browser.newPage({baseURL,viewport:{width,height:840}})));
 const [page,other,mentor]=pages,[a,b,m,o]=pages.map(p=>flow(p,baseURL!));
 try{
  const user=await a.register();await b.register();const teacher=await m.register('mentor');await o.sign('O');
  const list='posts?board='+encodeURIComponent('질문·답변');
  const start=(await a.request(list)).total_reactions;
  await page.goto('/community');await page.getByRole('button',{name:'커뮤니티 글쓰기'}).click();
  await page.getByLabel('제목').fill('수학 오답 정리 방법');await page.getByLabel('내용').fill('풀이를 어떻게 기록하시나요?');
  await page.getByRole('button',{name:'게시글 등록'}).click();await expect(page.getByText('수학 오답 정리 방법').first()).toBeVisible();
  const pid=(await a.request(list)).items[0].post_id,url='posts/'+pid;
  const content={board:'질문·답변',title:'일차함수 오답 정리',body:'오답을 분류하는 방법이 궁금해요.'};
  await b.request(url,content,'PATCH',404);await a.request(url,content,'PATCH');
  for(const board of ['정보 공유','멘토링']){
    const item=await b.request('posts',{...content,board,title:board==='정보 공유'?'과학관 체험 준비물':'첫 수업 전 확인할 것'});
    expect((await a.request('posts?board='+encodeURIComponent(board))).items[0].post_id).toBe(item.post_id);
  }
  const c=await b.request(url+'/comments',{body:'개념과 계산 실수로 나눠 보세요.'});
  const react=url+'/reactions';
  await b.request(react,{},'PUT');await b.request(react,{},'PUT');
  const row=async()=> (await a.request(url)).items[0];
  expect((await row()).comments).toHaveLength(1);expect((await row()).reactions).toBe(1);
  expect((await a.request(list)).popular[0].post_id).toBe(pid);
  expect(JSON.stringify(await row())).not.toContain(user.id);
  await other.goto('/community');await expect(other.getByText(content.title).first()).toBeVisible();
  await b.screen('08-community');
  await b.request(react,{},'DELETE');expect((await a.request(list)).total_reactions).toBe(start);
  expect((await a.request(list)).popular.some((x:{post_id:string})=>x.post_id===pid)).toBe(false);
  const flag=await a.request('flags',{comment_id:c.comment_id,reason:'답변 확인'});
  await o.request('admin/flags/'+flag.flag_id,{action:'hide'},'PATCH');
  expect((await row()).comments).toHaveLength(0);
  await b.request(react,{},'PUT');
  const report=await b.request('flags',{post_id:pid,reason:'글 확인'}),handle='admin/flags/'+report.flag_id;
  await o.request(handle,{action:'hide'},'PATCH');
  expect((await a.request(list)).total_reactions).toBe(start);await b.request(url,undefined,'GET',404);
  await o.request(handle,{action:'restore'},'PATCH');expect((await row()).reactions).toBe(1);
  await b.request(url,{},'DELETE',404);await a.request(url,{},'DELETE');await b.request(url,undefined,'GET',404);
  expect((await a.request(list)).total_reactions).toBe(start);
  const pref={lessons:true,community:false,support:false};await a.request('settings',pref,'PUT');
  const p=(await a.request('me')).profile;
  await a.request('me',{...p,goal:'교육 연구자'},'PATCH');
  const password='Only-local-test-987';
  await a.request('auth/change_password',{password,current_password:'incorrect-fixture'},'POST',403);
  await a.request('auth/change_password',{password,current_password:user.credentials.password});
  await a.request('auth/logout',{});await a.request('auth/login',user.credentials,'POST',401);
  await a.request('auth/login',{...user.credentials,password});
  expect((await a.request('me')).profile.goal).toBe('교육 연구자');
  expect(await a.request('settings')).toEqual(pref);expect((await b.request('settings')).community).toBe(true);
  expect((await a.request('home')).notifications.filter((x:{kind:string})=>['reaction','comment'].includes(x.kind))).toHaveLength(0);
  await page.goto('/settings');await expect(page.getByLabel('답변·공감')).not.toBeChecked();
  const question=await a.request('tickets',{body:'공부 일정 변경 방법'});
  expect(question.status).toBe('open');
  await b.request('tickets/'+question.ticket_id,undefined,'GET',404);
  await o.request('admin/tickets/'+question.ticket_id,{answer:'학습 관리에서 날짜를 선택하세요.'},'PATCH');
  await page.goto('/help');await expect(page.getByText('수업에 들어갈 수 없어요')).toBeVisible();
  await expect(page.getByText(/답변 · 학습 관리/)).toBeVisible();
  expect((await b.request('tickets')).items).toEqual([]);
  const entry=await a.request('study_logs',{day:'2026-12-16',subject:'수학',kind:'교과',score:78,minutes:40,reflection:'개인 상담 내용'});
  for(const title of ['과학부 발표','장학 지원','진로 체험']){
   const t=await a.request('tasks',{title,day:'2026-12-15',stage:2});await a.request('tasks/'+t.task_id,{done:true},'PATCH');
  }
  const {options}=await a.request('resumes');expect(options).toHaveLength(3);
  const cv=await a.request('resumes',{title:'학습과 동아리',ids:[entry.study_log_id,options[1].id]}),target='resumes/'+cv.resume_id;
  expect((await a.request('resumes')).items[0].resume_id).toBe(cv.resume_id);
  expect((await a.request(target)).items).toEqual(['2026-12-16 · 수학 · 40분 · 78점','2026-12-15 · 과학부 발표']);
  await b.request(target,undefined,'GET',404);
  await page.goto('/resumes');await page.getByRole('link',{name:/학습과 동아리/}).click();
  await expect(page.locator('.document').getByText(/과학부 발표/)).toBeVisible();
  await expect(page.locator('.document .entry')).toHaveCount(2);await a.screen('08-resume');
  await verifyMentor(m,o,teacher.id);
  const {lesson_id,match_id}=await makeLesson(a,m,o,teacher.id);
  await page.goto('/me');await page.getByRole('link',{name:'내 수업과 상담 이력'}).click();
  await expect(page.getByRole('link',{name:'수업 열기'})).toHaveAttribute('href','/lessons?id='+lesson_id);
  const data={lesson_id,kind:'교육봉사'};
  await m.request('mentor_activities',data,'POST',409);await m.request('matches/'+match_id+'/complete',{});
  const {activity_id}=await m.request('mentor_activities',data);await m.request('mentor_activities',data,'POST',409);
  const certificate='mentor_activities/'+activity_id+'/certificate',review='admin/mentor_activities/'+activity_id;
  await m.request(certificate,undefined,'GET',404);await o.request(review+'/incentive',{amount:1},'PUT',409);
  const first=await o.request(review,{},'PATCH');expect(await o.request(review,{},'PATCH')).toEqual(first);
  for(const amount of [1000,1000,2000])await o.request(review+'/incentive',{amount},'PUT');
  expect((await m.request('me/incentives')).items[0].history).toHaveLength(2);
  expect((await m.request(certificate))).toMatchObject({minutes:60,kind:'교육봉사',amount:2000});
  await b.request(certificate,undefined,'GET',404);
  await mentor.goto('/mentor/activities');await expect(mentor.getByText(/확인된 활동 60분/)).toBeVisible();await m.screen('08-portfolio');
  await mentor.getByRole('link',{name:'인증서 열기'}).click();await expect(mentor.getByText('모의 멘토 활동 인증서')).toBeVisible();
  await a.sign('A');const payments=await a.request('payment_history');expect(payments.items.length).toBeGreaterThan(0);
  await b.request('payment_history/'+payments.items[0].payment_id,undefined,'GET',404);
  expect((await b.request('payment_history')).items).toEqual([]);
 }finally{await Promise.all(pages.map(p=>p.close()))}
});
test('08 대면 상담과 온라인 과외를 완료한 실제 수업별로 한 번만 연결한다',async({browser,baseURL})=>{
 const pages=await Promise.all(Array.from({length:3},()=>browser.newPage({baseURL})));
 const [a,m,o]=pages.map(p=>flow(p,baseURL!));
 try{
  await a.register();const t=await m.register('mentor');await o.sign('O');await verifyMentor(m,o,t.id);
  for(const [kind,lesson_type] of [['상담','offline'],['과외','online']]){
   const {match_id}=await a.request('matches',{mentor_id:t.id,subject:'수학',request:'수열',lesson_type,starts_at:'2031-01-07T07:00:00Z',ends_at:'2031-01-07T08:30:00Z'});
   await m.request('matches/'+match_id+'/accept',{});
   const {lesson_id}=await o.request('matches/'+match_id+'/approve',{});
   if(lesson_type==='offline')await a.request('lessons/'+lesson_id+'/token',{},'POST',404);
   await m.request('matches/'+match_id+'/complete',{});
   const {activity_id}=await m.request('mentor_activities',{lesson_id,kind});
   await o.request('admin/mentor_activities/'+activity_id,{},'PATCH');
   expect(await m.request('mentor_activities/'+activity_id+'/certificate')).toMatchObject({lesson_id,kind,lesson_type,minutes:90});
  }
  expect((await m.request('mentor_activities')).items).toHaveLength(2);
 }finally{await Promise.all(pages.map(p=>p.close()))}
});
