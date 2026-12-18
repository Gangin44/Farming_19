import {expect,type Page} from '@playwright/test';
import {flow,verifyMentor} from './flow';
import type {RecommendationResult} from '../src/server/ai';

type User=Awaited<ReturnType<ReturnType<typeof flow>['register']>>;
type Counts={requested:number;approved:number;completed:number;minutes:number};
type Run={
 pages:Page[];baseURL:string;learner:User;teacher:User;before:Counts;
 plan:object;offer:{id:string};first:RecommendationResult;catalog:'examples'|'public';
};
// The same three independent sessions continue after choosing an item from either catalog.
export async function followLesson({pages,baseURL,learner,teacher,before,plan,offer,first,catalog}:Run){
  const [student,mentor,admin]=pages,[a,m,o]=pages.map(p=>flow(p,baseURL));
  const counts=async()=> (await o.request('admin/dashboard')).counts;
  const capture=catalog==='examples'?'10-':'public-';
  await verifyMentor(m,o,teacher.id);
  const {match_id}=await a.request('matches',{mentor_id:teacher.id,subject:'수학',request:'웹 개발에 필요한 함수 연습',lesson_type:'online',starts_at:'2031-01-07T05:00:00Z',ends_at:'2031-01-07T06:00:00Z'});
  const match='matches/'+match_id;
  await mentor.goto('/mentor/requests');await expect(mentor.getByRole('button',{name:'수락',exact:true}).first()).toBeVisible();
  await m.screen(capture+'request');
  await mentor.getByRole('button',{name:'수락',exact:true}).first().click();
  await expect.poll(async()=>(await o.request(match)).status).toBe('accepted');
  const {lesson_id}=await o.request(match+'/approve',{}),path='lessons/'+lesson_id;
  await Promise.all([student.goto('/lessons?id='+lesson_id),mentor.goto('/mentor/lessons?id='+lesson_id)]);
  for(const p of [student,mentor])await p.getByRole('button',{name:'모의 수업 입장'}).click();
  const body='일차함수 그래프를 그려 볼까요?';
  await m.request(path+'/messages',{body,request_id:crypto.randomUUID()});
  await expect(student.getByText(body,{exact:false})).toBeVisible();
  await expect(student.getByRole('button',{name:'수업 나가기'})).toBeVisible();await a.screen(capture+'lesson');
  const room=async()=> (await o.request('admin/monitor')).items.find((r:{lesson_id:string})=>r.lesson_id===lesson_id);
  await expect(mentor.getByRole('button',{name:'수업 나가기'})).toBeVisible();
  const leave=student.waitForResponse(r=>r.url().endsWith('/presence'));
  await student.getByRole('button',{name:'수업 나가기'}).click();
  expect((await leave).ok()).toBe(true);expect((await room()).ended).toBeNull();
  await mentor.goto('/mentor/requests');
  await expect.poll(async()=>(await room()).ended).toBeTruthy();
  const {assignment_id}=await m.request(path+'/assignments',{title:'일차함수 그래프',due_at:'2031-01-07T08:00:00Z'});
  const {submission_id}=await a.request(path+'/assignments/'+assignment_id+'/submissions',{body:'기울기와 절편을 구했어요.'});
  const {feedback_id}=await m.request(path+'/feedback',{submission_id,score:75,understanding:'이해',body:'그래프 연습'});
  expect((await a.request('reports')).levels[1].delta).toBe(15);
  await m.request(path+'/feedback/'+feedback_id,{revision:1,score:73,understanding:'응용',body:'두 점의 좌표를 다시 확인해 보세요.'},'PATCH');
  await m.request(match+'/complete',{});
  await student.goto('/reports');await expect(student.getByText('13점 올랐어요')).toBeVisible();
  await a.screen(capture+'report');
  await student.getByLabel('종료일').fill('2026-12-17');
  await expect(student.getByText('마감일 기준 과제 0건 중 0건 제출')).toBeVisible();
  await expect(student.getByText('첫 평가 · 변화량 보류')).toBeVisible();
  await student.getByRole('button',{name:'전체 기간 보기'}).click();
  await expect(student.getByText('13점 올랐어요')).toBeVisible();
  const next=student.waitForResponse(r=>r.url().endsWith('/api/recommendations')&&r.request().method()==='POST');
  await student.getByRole('button',{name:'AI 피드백과 재추천'}).click();
  await expect(student.getByText(/AI 미사용 · 조건 기반/)).toBeVisible();
  const refreshed:RecommendationResult=(await (await next).json()).data;
  expect(refreshed.request_id).not.toBe(first.request_id);
  if(catalog==='examples'){
    const same=refreshed.cases.find(x=>x.case_id===first.cases[0].case_id);
    expect(same).toBeDefined();expect(same?.components.성취도).not.toBe(first.cases[0].components.성취도);
  }else{
    expect(refreshed.published).toBe(true);expect(refreshed.cases).toEqual([]);
    expect(refreshed.evidence).toHaveLength(430);
    expect(refreshed.evidence.every(r=>r.mode==='file')).toBe(true);
    expect(refreshed.universities.some(u=>u.title==='강원대학교'&&u.tuition==='4231664.8')).toBe(true);
    expect(refreshed.majors.some(m=>m.title==='컴퓨터공학과'&&m.fieldMention)).toBe(true);
  }
  const comparison=await a.request('simulations',{base:plan,change:plan});
  expect(comparison.comparison.actual).toBe(73);expect(comparison.base.baseline_ids).toContain(feedback_id);
  const {activity_id}=await m.request('mentor_activities',{lesson_id,kind:'교육봉사'});
  await o.request('admin/mentor_activities/'+activity_id,{},'PATCH');
  for(const actor of [a,m,o])await actor.request('auth/logout',{});
  await a.request('auth/login',learner.credentials);await m.request('auth/login',teacher.credentials);await o.sign('O');
  await mentor.goto('/mentor/activities');await admin.goto('/admin');
  await Promise.all(pages.map(p=>p.reload()));
  for(const actor of [a,m,o]){
   const row=await actor.request(match);
   expect(row).toMatchObject({match_id,lesson_id,status:'completed'});
   expect(row.work).toEqual(actor===o?[]:[expect.objectContaining({assignment_id,submission_id,feedback_id,score:73,activity_id})]);
  }
  expect((await a.request('opportunities?saved=1')).items[0].opportunity_id).toBe(offer.id);
  expect((await a.request('home')).progress).toMatchObject({count:6,done:1});
  expect(await m.request('mentor_activities/'+activity_id+'/certificate')).toMatchObject({lesson_id,minutes:60});
  expect(await counts()).toMatchObject({requested:before.requested+1,approved:before.approved+1,completed:before.completed+1,minutes:before.minutes+60});
  await expect(student.getByText('13점 올랐어요')).toBeVisible();
  await expect(mentor.getByText(/확인된 활동 60분/)).toBeVisible();await m.screen(capture+'activity');
  await expect(admin.getByText('신청 학생',{exact:false}).first()).toBeVisible();await o.screen(capture+'admin');
}
