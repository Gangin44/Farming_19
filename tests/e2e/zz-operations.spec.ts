import {test,expect} from '@playwright/test';
import {flow,makeLesson,testDB,verifyMentor} from '../flow';
import {ingest,examples} from '../../src/server/catalog/local.mjs';
import {policyCSV,type Policy} from '../../src/lib/operations';
function regionHistory(teacher:string,region:string){
 const db=testDB();
 try{
  const add=db.prepare("insert into matches values(?,?,?,'수학',?,?,'rejected')");
  const users=Array.from({length:11},()=>crypto.randomUUID());
  for(const uid of users){
   db.prepare("insert into profiles values(?,null,'student',0,null,0)").run(uid);
   db.prepare("insert into accounts(user_id,profile) values(?,?)").run(uid,JSON.stringify({region}));
  }
  for(const [period,n] of [['2035-01',9],['2035-02',10],['2035-03',13]] as const)for(let i=0;i<n;i++){
   const mid=crypto.randomUUID(),uid=users[i%11],start=period+'-10T01:00:00Z';
   add.run(mid,uid,teacher,start,period+'-10T02:00:00Z');
   db.prepare("insert into history values(?,?,null,'requested',?,?)").run(crypto.randomUUID(),mid,uid,start);
  }
  for(const [unit,value,period] of [['명','8','2035-03'],['건','12','2035-04']]){
   const key=crypto.randomUUID();
   const r={source_mode:'demo',dataset_id:'resources',title:unit==='명'?'교육 인력':'다음 달 수업 가능 건수',kind:'지역집계',region,unit,value,period,collected_on:'2035-03-20',metadata:{metric:unit==='건'?'monthly_match_capacity':'staff'}};
   db.prepare('insert into sources values(?,?,?,?,?,?,?)').run(key,'가상시험센터','resources',key,key,JSON.stringify(r),'2035-03-20T00:00:00Z');
   db.prepare('insert into resources values(?,?,?)').run(key,r.kind,JSON.stringify(r));
  }
 }finally{db.close()}
}
for(const width of [375,1280])test('09 '+width+' 관리자 5개 업무·집계·마지막 정상본과 정책 파일',async({browser,baseURL})=>{
 test.setTimeout(65000);
 const pages=await Promise.all(Array.from({length:4},()=>browser.newPage({baseURL,viewport:{width,height:840}})));
 const [a,m,o,b]=pages.map(p=>flow(p,baseURL!));
 const admin=pages[2];
 try{
  const user=await a.register(),teacher=await m.register('mentor');await o.sign('O');await b.register();
  for(const actor of [a,m])for(const url of ['dashboard','members','monitor','imports','policy_reports','staff','audit_logs','announcements','tickets','mentor_activities','matches'])await actor.request('admin/'+url,undefined,'GET',404);
  const member='admin/members/'+user.id;
  await o.request(member,{action:'check'},'PATCH');
  expect((await o.request('admin/members')).items.find((x:{user_id:string})=>x.user_id===user.id)).toMatchObject({reviewed:true,role:'student'});
  await verifyMentor(m,o,teacher.id);
  await o.request('admin/members/'+teacher.id,{action:'recheck'},'PATCH');
  expect((await m.request('me')).verification_status).toBe('pending');
  await o.request('admin/mentors/'+teacher.id,{decision:'verified'},'PATCH');
  const counts=async()=> (await o.request('admin/dashboard')).counts;
  const before=await counts();
  const {match_id,lesson_id,path}=await makeLesson(a,m,o,teacher.id);
  await o.request('matches/'+match_id+'/approve',{},'POST',409);
  expect(await counts()).toMatchObject({requested:before.requested+1,approved:before.approved+1});
  await a.request(path+'/presence',{state:'enter'});await m.request(path+'/messages',{body:'비공개 수업 대화'});
  const flag=await a.request('flags',{purpose:'help',reason:'검토',lesson_id});
  await a.request(path+'/presence',{state:'leave'});
  const monitor=await o.request('admin/monitor');
  expect(monitor.items.find((x:{lesson_id:string})=>x.lesson_id===lesson_id)).toMatchObject({started:expect.any(String),ended:expect.any(String),flags:1});
  expect(JSON.stringify(monitor)).not.toContain('비공개 수업 대화');
  await o.request('admin/flags/'+flag.flag_id+'/decision',{resolution:'연계 안내'},'PATCH');
  expect((await o.request('admin/flags')).items.find((x:{flag_id:string})=>x.flag_id===flag.flag_id).resolution).toBe('연계 안내');
  const safety=await a.request('flags',{purpose:'safety',reason:'신고',lesson_id});
  await o.request('admin/flags/'+safety.flag_id+'/decision',{restrict:'mentor',resolution:'참여 제한'},'PATCH');
  await m.request(path+'/token',{},'POST',404);
  const offered=async()=>[(await a.request('home')).mentors,(await a.request('mentors')).items]
   .map(rows=>rows.some((row:{mentor_id:string})=>row.mentor_id===teacher.id));
  expect(await offered()).toEqual([false,false]);
  await o.request('admin/members/'+teacher.id,{action:'release'},'PATCH');
  expect(await offered()).toEqual([true,true]);
  await m.request('matches/'+match_id+'/complete',{});
  const {activity_id}=await m.request('mentor_activities',{lesson_id,kind:'상담'});
  const url='admin/mentor_activities/'+activity_id;
  await o.request(url,{},'PATCH');await o.request(url,{},'PATCH');await o.request(url+'/incentive',{amount:5000},'PUT');
  expect(await counts()).toMatchObject({minutes:before.minutes+60,completed:before.completed+1});
  expect((await m.request('me/incentives')).items[0].amount).toBe(5000);
  const alt=await makeLesson(a,m,o,teacher.id,7);await a.request('matches/'+alt.match_id+'/cancel',{});
  expect((await counts()).cancelled).toBe(before.cancelled+1);
  const region='=가상시험'+width;
  regionHistory(teacher.id,region);
  const restricted=await o.request('admin/dashboard?start=2035-01-01&end=2035-01-31&region='+encodeURIComponent(region));
  expect(restricted.counts).toBeNull();
  expect((await o.request('admin/dashboard?start=2035-03-01&end=2035-03-31&region='+encodeURIComponent(region))).counts).toMatchObject({users:11,requested:13});
  const policy='admin/policy_reports?period=2035-03';
  const rows=(await o.request(policy)).items as Policy[];
  expect(rows.find(r=>r.region===region)).toMatchObject({previous:10,current:13,capacity:12,estimate:16,shortage:4});
  expect((await o.request('admin/policy_reports?period=2035-02')).items[0].estimate).toBeNull();
  const {policy_report_id}=await o.request(policy,{});
  const download=async()=> (await admin.request.get('/api/admin/policy_reports/'+policy_report_id+'/download')).text();
  const csv=await download();expect(csv.replace(/^\uFEFF/,'')).toBe(policyCSV(rows,true).slice(1));
  expect(csv).not.toContain(user.id);expect(csv).toContain("'=가상시험");
  const load='admin/imports';
  await o.request(load,{dataset:'resources'});
  const dataset=async()=> (await o.request(load)).stats.find((x:{dataset_id:string})=>x.dataset_id==='resources');
  const success=await dataset();expect(success.state).toBe('success');
  const db=testDB();
  try{expect(()=>ingest(db,'resources',()=>[examples('resources')[0],{}])).toThrow()}finally{db.close()}
  expect(await dataset()).toMatchObject({failed:success.failed+1,lastGood:success.lastGood,state:'failed'});
  expect((await o.request(policy)).items).toEqual(rows);expect(await download()).toEqual(csv);
  const item=(await a.request('opportunities')).items[0];
  const issue=await a.request('data_error_reports',{target_type:'opportunity',target_id:item.opportunity_id,reason:'기한 확인 요청'});
  await o.request('admin/data_error_reports/'+issue.report_id,{status:'confirmed',resolution:'가상 원문과 기한 대조'},'PATCH');
  expect((await o.request('admin/data_error_reports')).items.find((x:{report_id:string})=>x.report_id===issue.report_id).resolution).toBe('가상 원문과 기한 대조');
  const announcement={body:'시험 공지 '+width,audience:'student',visible:true};
  const notices='admin/announcements',n=await o.request(notices,announcement);
  const has=async(actor:typeof a)=> (await actor.request('announcements')).items.some((i:{announcement_id:string})=>i.announcement_id===n.announcement_id);
  expect(await has(a)).toBe(true);expect(await has(m)).toBe(false);
  await o.request(notices+'/'+n.announcement_id,{...announcement,body:'비공개 변경',visible:false},'PATCH');
  expect(await has(a)).toBe(false);
  const ticket=await a.request('tickets',{body:'과제 제출 방법'}),ticketURL='admin/tickets/'+ticket.ticket_id;
  await o.request(ticketURL+'/assign',{staff:(await o.request('me')).user_id},'PATCH');
  await o.request(ticketURL,{answer:'수업 상세를 열어 주세요.'},'PATCH');
  await b.request('tickets/'+ticket.ticket_id,undefined,'GET',404);
  const received=async(actor:typeof a)=> (await actor.request('home')).notifications.some((x:{source_id:string})=>x.source_id===ticket.ticket_id);
  expect(await received(a)).toBe(true);expect(await received(b)).toBe(false);
  for(const [key,label] of [['','신청 학생'],['members','회원 상태'],['matches','신고와 도움 요청'],['imports','최근 수집 실패'],['notices','공지 작성']]){
   await admin.goto('/admin'+(key?'/'+key:''));await expect(admin.getByText(label,{exact:false}).first()).toBeVisible();
   if(key==='imports'){await admin.getByLabel('신청 기준월').fill('2035-03');await expect(admin.getByText(/공급 4건 부족/).first()).toBeVisible()}
   await o.screen('09-'+(key||'dashboard'));
  }
 }finally{await Promise.all(pages.map(p=>p.close()))}
});
