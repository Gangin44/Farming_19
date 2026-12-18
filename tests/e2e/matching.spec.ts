import {test,expect} from '@playwright/test';
import {flow} from '../flow';
for(const width of [375,1280])test('06 '+width+' 신청 경합·승인·일정·취소·완료 후기',async({browser,baseURL})=>{
 const pages=await Promise.all(Array.from({length:4},()=>browser.newPage({baseURL,viewport:{width,height:840}})));
 try{
  const [a,b,m,o]=pages.map(p=>flow(p,baseURL!));
  const student=await a.register();await b.register();const mentor=await m.register('mentor');await o.sign('O');
  await m.request('me/mentor_profile',{...(await m.request('me')).profile,slots:[{day:'화',start:'13:00',end:'19:00'}]},'PUT');
  const path='admin/mentors/'+mentor.id;
  const directory=async()=>a.request('mentors?subject='+encodeURIComponent('수학')+'&major='+encodeURIComponent('수학교육')+'&lesson_type=online&starts_at=2031-01-07T05:00:00Z&ends_at=2031-01-07T06:00:00Z');
  expect((await a.request('mentors')).questions).toHaveLength(3);
  const find=async()=> (await directory()).items.find((c:{mentor_id:string})=>c.mentor_id===mentor.id);
  expect(await find()).toBeUndefined();
  await a.request(path,{decision:'verified'},'PATCH',404);
  await o.request(path,{decision:'verified'},'PATCH');
  expect((await find()).profile.subjects).toContain('수학');
  const p=(await m.request('me')).profile;
  await m.request('me/mentor_profile',{...p,slots:[{day:'화',start:'15:00',end:'19:00'}]},'PUT');
  expect(await find()).toBeUndefined();
  await m.request('me/mentor_profile',p,'PUT');
  const payload={mentor_id:mentor.id,subject:'수학',request:'함수 그래프',lesson_type:'online',starts_at:'2031-01-07T05:00:00Z',ends_at:'2031-01-07T06:00:00Z'};
  await pages[0].goto('/mentors?subject='+encodeURIComponent('수학'));
  await expect(pages[0].getByRole('heading',{name:/검증된 멘토 [1-9]/})).toBeVisible();await a.screen('06-mentors');
  await pages[0].locator('summary').filter({hasText:'수학교육'}).last().click();
  await expect(pages[0].getByText('지도 경험 · 학습 지도').last()).toBeVisible();
  await expect(pages[0].getByText(/화 13:00~19:00/).last()).toBeVisible();
  const first=await a.request('matches',payload);
  expect(first).toMatchObject({status:'requested',lesson_id:null});
  for(const actor of [a,m]) expect((await actor.request('matches')).items).toContainEqual(expect.objectContaining({match_id:first.match_id,status:'requested'}));
  await a.request('matches',payload,'POST',409);
  const second=await b.request('matches',payload);
  const post=(id:string,op:string)=>'matches/'+id+'/'+op;
  const outcomes=await Promise.all([first,second].map(v=>pages[2].request.post('/api/'+post(v.match_id,'accept'),{headers:{Origin:baseURL!},data:{}})));
  expect(outcomes.map(r=>r.status()).sort()).toEqual([200,409]);
  const i=outcomes[0].ok()?0:1;
  const [x,y]=i?[b,a]:[a,b],mid=[first,second][i].match_id;
  await m.request(post([second,first][i].match_id,'reject'),{});
  expect((await y.request('home')).notifications.some((n:{kind:string})=>n.kind==='rejected')).toBe(true);
  const adjacent=await x.request('matches',{...payload,starts_at:'2031-01-07T06:00:00Z',ends_at:'2031-01-07T07:00:00Z'});
  await m.request(post(adjacent.match_id,'accept'),{});await o.request(post(adjacent.match_id,'reject'),{});
  expect((await x.request('matches/'+adjacent.match_id))).toMatchObject({status:'rejected',lesson_id:null});
  expect((await o.request('matches/'+mid)).status).toBe('accepted');
  await pages[3].goto('/admin/matches');await expect(pages[3].getByText('함수 그래프').first()).toBeVisible();await o.screen('06-approval');
  const approved=await Promise.all([1,2].map(()=>pages[3].request.post('/api/'+post(mid,'approve'),{headers:{Origin:baseURL!},data:{}})));
  expect(approved.map(r=>r.status()).sort()).toEqual([200,409]);
  const lid=(await (await x.request('matches/'+mid))).lesson_id;
  await m.request('lessons/'+lid,{title:'개념 정리'},'PATCH');
  for(const actor of [x,m]){
    const rows=(await actor.request('calendar')).items.filter((c:{lesson_id:string})=>c.lesson_id===lid);
    expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({request:'함수 그래프',lesson_type:'online',title:'개념 정리'});
  }
  await m.request(post(mid,'complete'),{});
  const review='lessons/'+lid+'/reviews',body={rating:4,comment:'천천히 설명해 주셨어요'};
  await y.request(review,body,'POST',404);
  const posted=await x.request(review,body);await x.request(review,body,'POST',409);
  const reviews='mentors/'+mentor.id+'/reviews';
  expect((await x.request(reviews)).items).toHaveLength(0);
  await o.request('admin/reviews/'+posted.review_id,{comment:body.comment},'PATCH');
  expect((await y.request(reviews)).items).toEqual([body]);
  expect(JSON.stringify(await y.request(reviews))).not.toContain(student.id);
  const retry=await y.request('matches',payload);await m.request(post(retry.match_id,'accept'),{});
  const approved2=await o.request(post(retry.match_id,'approve'),{});
  await y.request(post(retry.match_id,'cancel'),{});
  for(const actor of [y,m,o]){
    expect((await actor.request('calendar')).items.some((c:{lesson_id:string})=>c.lesson_id===approved2.lesson_id)).toBe(false);
    expect((await actor.request('matches/'+retry.match_id)).status).toBe('cancelled');
  }
  await m.request('lessons/'+approved2.lesson_id,{title:'취소 후'},'PATCH',404);
  expect((await x.request('matches')).items.some((v:{match_id:string;completed_at:string})=>v.match_id===mid&&v.completed_at)).toBe(true);
 }finally{await Promise.all(pages.map(p=>p.close()))}
});
