import {test,expect} from '@playwright/test';
import {flow,makeLesson,verifyMentor,testDB} from '../flow';
for(const width of [375,1280])test('07 '+width+' 수업 파일·상담·평가 정정·권한 회수',async({browser,baseURL})=>{
 test.setTimeout(65000);
 const pages=await Promise.all(Array.from({length:4},()=>browser.newPage({baseURL,viewport:{width,height:840}})));
 const [student,mentor,,stranger]=pages;
 const [a,m,o,b]=pages.map(p=>flow(p,baseURL!));
 try{
  const user=await a.register(),teacher=await m.register('mentor');await o.sign('O');await b.register();
  await verifyMentor(m,o,teacher.id);
  const {path,lesson_id,match_id}=await makeLesson(a,m,o,teacher.id);
  const token=path+'/token',messages=path+'/messages';
  for(const actor of [b,o]){
    await actor.request(path,undefined,'GET',404);await actor.request(token,{},'POST',404);
    await actor.request(messages,undefined,'GET',404);
  }
  for(const actor of [a,m])expect(await actor.request(token,{})).toEqual({demo:true,recording:false});
  const db=testDB();
  try{
   for(const method of ['admin_verified','provider_test','provider_live']){
    db.prepare('update identity_checks set verification_method=? where user_id=?').run(method,user.id);
    await m.request(token,{},'POST',404);
   }
   db.prepare("update identity_checks set verification_method='demo_mock' where user_id=?").run(user.id);
   const old=db.prepare('select expires_at from identity_checks where user_id=?').get(teacher.id)!;
   db.prepare("update identity_checks set expires_at='2020-01-01' where user_id=?").run(teacher.id);
   await a.request(token,{},'POST',404);
   db.prepare('update identity_checks set expires_at=? where user_id=?').run(old.expires_at,teacher.id);
   db.prepare("update accounts set verification_status='pending' where user_id=?").run(teacher.id);
   await a.request(token,{},'POST',404);
   db.prepare("update accounts set verification_status='verified' where user_id=?").run(teacher.id);
  }finally{db.close()}
  await student.goto('/lessons?id='+lesson_id);await mentor.goto('/mentor/lessons?id='+lesson_id);
  const enter=student.getByRole('button',{name:'모의 수업 입장'});
  await enter.click();await student.getByRole('button',{name:'수업 나가기'}).click();await expect(enter).toBeVisible();
  await enter.click();await expect(student.getByRole('button',{name:'마이크 켜기'})).toBeVisible();
  await a.request(messages,{body:'010-0000-0000'},'POST',400);
  const msg={body:'함수 문제를 함께 풀어요',request_id:crypto.randomUUID()};
  expect(await a.request(messages,msg)).toEqual(await a.request(messages,msg));
  await expect(mentor.getByText(msg.body,{exact:false})).toHaveCount(1);
  await a.screen('07-classroom');
  await m.request(path+'/notes',{body:'그래프 지도'});
  expect((await a.request(path)).notes).toEqual([]);
  expect((await m.request(path)).notes[0].body).toBe('그래프 지도');
  const flag=await a.request('flags',{purpose:'safety',reason:'신고',lesson_id});
  await a.request('flags',{purpose:'help',reason:'상담 필요',lesson_id});
  expect((await a.request(messages,{body:'도움이 필요해요'})).help).toBe(true);
  expect((await o.request('admin/flags')).items.filter((x:{lesson_id:string})=>x.lesson_id===lesson_id)).toHaveLength(3);
  await b.request('admin/flags',undefined,'GET',404);
  const review='admin/flags/'+flag.flag_id+'/review';
  await o.request(review,{reason_code:'help'},'POST',403);
  expect((await o.request(review,{reason_code:'safety'})).items[0].body).toBe(msg.body);
  const audit=testDB();
  try{expect(audit.prepare('select * from audit_logs where target_id=?').get(flag.flag_id)).toMatchObject({reason_code:'safety',actor_id:(await o.request('me')).user_id,created_at:expect.any(String)})}finally{audit.close()}
  const file=async(route:string,assignment_id?:string)=>{
    const data=Buffer.from('%PDF-1.4\ntest\n%%EOF');
    const result=await a.request(route+'/files',{mime:'application/pdf',bytes:data.length,assignment_id});
    const r=await student.request.put(result.url,{data,headers:{Origin:baseURL!,'Content-Type':'application/pdf'}});
    expect(r.status()).toBe(200);return route+'/files/'+result.file_id;
  };
  const f=await file(path);
  await b.request(f,undefined,'GET',404);
  const link=(await m.request(f)).url;
  expect((await stranger.request.get(link)).status()).toBe(403);
  expect((await (await mentor.request.get(link)).body()).toString()).toContain('%PDF');
  await a.request('auth/logout',{});await a.request('auth/login',user.credentials);
  expect(await a.request(path)).toMatchObject({messages:[{body:msg.body},{body:'도움이 필요해요'}],files:[{mime:'application/pdf'}]});
  const log={subject:'수학',kind:'학습',day:'2026-12-17',minutes:30,score:null,reflection:'틀린 문제 정리'};
  const record=await a.request('study_logs',log);await a.request('study_logs',{...log,minutes:20});
  await a.request(path+'/journal',{id:record.study_log_id});
  expect((await m.request(path)).journal).toEqual([{day:log.day,body:log.reflection,minutes:30}]);
  const plan={goal:'웹 개발',major:'',school:'',year:2027,track:'수시',hours:1,target:90,subject:'수학'};
  await a.request('plans',plan);
  await a.request('exams',{day:'2031-01-07',title:'중간고사'});
  for(const [i,score] of [60,75].entries()){
    const {assignment_id}=await m.request(path+'/assignments',{title:'함수 '+i,due_at:'2031-01-07T08:00:00Z'});
    if(!i){
     await student.goto('/study');
     await student.getByLabel('날짜별 일정').fill('2031-01-07');
     for(const name of ['수업 · 수학','과제 · 함수 0','시험 · 중간고사'])await expect(student.getByText(new RegExp(name)).last()).toBeVisible();
     await student.getByLabel('목표',{exact:true}).fill('웹 개발자');await student.getByRole('button',{name:'목표 저장'}).click();
     await expect(student.getByText('목표를 저장했어요.')).toBeVisible();
     await student.reload();await expect(student.getByLabel('목표',{exact:true})).toHaveValue('웹 개발자');
     await a.screen('07-study');await expect.poll(async()=>(await mentor.request.get(link)).status()).toBe(403);
     await m.request('matches/'+match_id+'/complete',{});await a.request(token,{},'POST',404);
     await a.request(messages,{body:'종료 후'},'POST',404);
    }
    const submitted=await file(path,assignment_id);
    const {submission_id}=await a.request(path+'/assignments/'+assignment_id+'/submissions',{body:'풀이 정리'});
    expect((await m.request(path)).assignments[i].answer).toBe('풀이 정리');
    expect((await mentor.request.get((await m.request(submitted)).url)).status()).toBe(200);
    const grade={submission_id,score,understanding:'이해',body:'함수 그래프 연습'};
    const g=await m.request(path+'/feedback',grade);
    await m.request(path+'/feedback',grade,'POST',409);
    const level=(await a.request('reports')).levels[1];
    expect(level.delta).toBe(i?15:null);expect(level.points).toHaveLength(i+1);
    if(i){
     const patch={revision:1,score:73,understanding:'응용',body:'이차 함수 복습'},url=path+'/feedback/'+g.feedback_id;
     expect(await m.request(url,patch,'PATCH')).toEqual({...g,revision:2});await m.request(url,patch,'PATCH',409);
     await b.request(url+'/revisions',undefined,'GET',404);
     expect((await a.request(url+'/revisions')).items).toMatchObject([{score:75},{score:73,previous_score:75}]);
     const result=await a.request('reports');expect(result.logs.reduce((n:number,l:{minutes:number})=>n+l.minutes,0)).toBe(50);
     expect(result.levels[1].delta).toBe(13);expect(result.levels[1].points).toHaveLength(2);
     expect(result.practice).toMatchObject([{score:73,body:patch.body,understanding:patch.understanding,feedback_id:g.feedback_id}]);
     expect(result.comparison.actual).toBe(73);expect(result.logs.at(-1).study_log_id).toBe(g.feedback_id);
     const sim=await a.request('simulations',{base:plan,change:plan});
     expect(sim.comparison.actual).toBe(73);expect(sim.practice).toEqual(result.practice);expect(sim.base.baseline_ids).toContain(g.feedback_id);
     expect((await b.request('reports')).practice).toHaveLength(0);
     await student.goto('/reports');await expect(student.getByText('13점 올랐어요')).toBeVisible();
     await a.screen('07-reports');await student.getByRole('button',{name:'AI 피드백과 재추천'}).click();
     await expect(student.getByText(/AI 미사용 · 조건 기반/)).toBeVisible();
     await student.goto('/roadmap');await expect(student.getByRole('link',{name:/평가 73점/})).toHaveAttribute('href','/reports#'+g.feedback_id);
    }
  }
  const cancel=await makeLesson(a,m,o,teacher.id,6);
  const data=await file(cancel.path);const saved=await m.request(data);
  await a.request('matches/'+cancel.match_id+'/cancel',{});
  await m.request(cancel.path+'/token',{},'POST',404);await m.request(data,undefined,'GET',404);
  expect((await mentor.request.get(saved.url)).status()).toBe(404);
  const blocked=await makeLesson(a,m,o,teacher.id,7);
  await a.request('blocks',{lesson_id:blocked.lesson_id});
  for(const rows of [(await a.request('home')).mentors,(await a.request('mentors')).items])
   expect(rows.some((r:{mentor_id:string})=>r.mentor_id===teacher.id)).toBe(false);
  await m.request(blocked.path+'/messages',{body:'재연락'},'POST',404);
 }finally{await Promise.all(pages.map(p=>p.close()))}
});
