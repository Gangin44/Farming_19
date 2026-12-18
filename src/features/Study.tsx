'use client';
import {useState} from 'react';
import Calendar from '@fullcalendar/react';
import week from '@fullcalendar/timegrid';
import month from '@fullcalendar/daygrid';
import ko from '@fullcalendar/core/locales/ko';
import {CartesianGrid,Line,LineChart,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import {api,Form,Row,useTask} from '@/components/ui';
import {useLoad,value} from '@/components/data';
import type {Dashboard} from '@/server/learning';
import type {Account} from '@/lib/account';
import type {Work} from '@/lib/classroom';
import type {RecommendationResult} from '@/server/ai';
import {koreaDay} from '@/lib/support';
import {koreaTime} from '@/lib/contracts';
import {Scores,Progress} from './Learning';
import {Linked} from './Support';
type Exam={title:string;day:string;exam_id:string};
const kst=(t:string)=>new Date(Date.parse(t)+32400000).toISOString().slice(0,19);
function Schedule({s,work}:{s:Dashboard;work:Work[]}){
 const {data,status,reload}=useLoad<{items:Exam[]}>('exams');
 const [date,choose]=useState(s.today);
 const events=[
  ...s.calendar.map(c=>({title:'수업 · '+c.subject,start:kst(c.starts_at),end:kst(c.ends_at),url:'/lessons?id='+c.lesson_id,color:'#5146ce'})),
  ...s.tasks.map(t=>({title:'활동 · '+t.title,start:t.day,url:'/roadmap#task-'+t.task_id,color:'#14705c'})),
  ...work.filter(w=>w.due_at).map(w=>({title:'과제 · '+w.title,start:koreaDay(new Date(w.due_at)),url:'/lessons?id='+w.lesson_id,color:'#84451a'})),
  ...(data?.items??[]).map(x=>({title:'시험 · '+x.title,start:x.day,url:'',color:'#99304d'}))
 ];
 const entries=events.filter(v=>v.start.startsWith(date));
 return <section className="agenda"><h2>학습 일정</h2>{status}
  <div className="desktopCalendar"><Calendar plugins={[week,month]} locale={ko} initialView="timeGridWeek" initialDate={s.today} timeZone="UTC"
   headerToolbar={{left:'prev,next today',center:'title',right:'timeGridWeek,dayGridMonth'}} events={events}
   height={470} scrollTime="08:00:00" eventTimeFormat={{hour:'2-digit',minute:'2-digit',hour12:false}}/></div>
  <label>날짜별 일정 (한국 시간)<input type="date" value={date} onChange={e=>choose(e.target.value)}/></label>
  {entries.map((v,i)=>v.url?<Row key={i} href={v.url}>{v.start.slice(11,16)} {v.title}</Row>:<p key={i}>{v.title}</p>)}
  {!entries.length&&<p>예정된 일정이 없어요.</p>}
  <details><summary>시험 일정 등록</summary><Form label="시험 추가" submit={async f=>{
    const day=value(f,'day');await api('exams',{title:value(f,'title'),day});choose(day);reload();
  }}><label>시험명<input name="title" required/></label><label>시험일<input name="day" type="date" required defaultValue={date}/></label></Form></details>
  <h2>수업 과제</h2>{work.map(w=><Row key={w.assignment_id} href={'/lessons?id='+w.lesson_id}>{w.submission_id?'제출 완료':w.due_at?koreaTime(w.due_at)+'까지':'제출 대기'} · {w.title}</Row>)}
  <Row href="/lessons">상담과 수업 열기</Row><Linked page="study"/>
 </section>;
}
function Report({s,work}:{s:Dashboard;work:Work[]}){
 const task=useTask(),[ai,answer]=useState<RecommendationResult>();
 const [from,start]=useState(''),[until,end]=useState('');
 const inPeriod=(day:string)=>(!from||day>=from)&&(!until||day<=until);
 const limited=!!(from||until);
 const assignments=limited?work.filter(w=>w.due_at&&inPeriod(koreaDay(new Date(w.due_at)))):work;
 const practice=s.practice.filter(v=>inPeriod(v.day));
 return <><h2>과목별 변화</h2>
 <div className="pair"><label>시작일<input type="date" value={from} max={until||undefined} onChange={e=>{start(e.target.value);answer(undefined)}}/></label><label>종료일<input type="date" value={until} min={from||undefined} onChange={e=>{end(e.target.value);answer(undefined)}}/></label></div>
 {limited&&<button className="textAction" onClick={()=>{start('');end('');answer(undefined)}}>전체 기간 보기</button>}
 {from&&until&&from>until&&<p role="alert">시작일을 종료일보다 앞선 날짜로 선택해 주세요.</p>}
 <p>100점 기준 · 실선은 실측{s.plan?.forecast!=null?'이고 점선은 기존 계획 예상치예요.':' 점수예요.'}</p>
 <div className="columns"><div>{[...s.levels].sort((a,b)=>Number(b.score!==null)-Number(a.score!==null)).map(l=>{
   const list=s.logs.filter(v=>v.subject===l.subject&&inPeriod(v.day));
   const ids=new Set(list.map(v=>v.study_log_id));
   const points=l.points.filter(v=>ids.has(v.study_log_id)),last=points.at(-1);
   const forecast=s.plan?.subject===l.subject?s.plan.forecast:null;
   const delta=points.length>1?Number((last!.score!-points[0].score!).toFixed(2)):null;
   const days=new Map<string,number>();for(const v of list)days.set(v.day,(days.get(v.day)??0)+v.minutes);
   return <section className="level" key={l.subject}><h3>{l.subject} · {last?last.score+'점':'미입력'}</h3>
   {last&&<><p className="lead">{delta===null?'첫 평가 · 변화량 보류':delta===0?'같은 점수를 유지했어요':Math.abs(delta)+'점 '+(delta>0?'올랐어요':'내렸어요')}</p>
    <ResponsiveContainer width="100%" height={190} minWidth={0}><LineChart data={points.map(v=>({...v,day:v.day.slice(5),forecast}))}>
     <CartesianGrid vertical={false} stroke="#e4e6f2"/><XAxis dataKey="day" fontSize={12}/><YAxis domain={[0,100]} width={36} fontSize={12}/><Tooltip/>
     <Line type="linear" dataKey="score" name="실측" stroke="#5146ce" strokeWidth={3} isAnimationActive={false}/>
     <Line type="linear" dataKey="forecast" name="예상" stroke="#14705c" strokeDasharray="6 4" dot={{r:5,fill:'white'}} isAnimationActive={false}/>
    </LineChart></ResponsiveContainer>
    {points.map(p=><p key={p.study_log_id}>{p.day} · {p.score}점 {p.assessment&&'· 멘토 평가 '+p.reflection}</p>)}</>}
    {!!days.size&&<details><summary>실제 학습 {list.reduce((n,v)=>n+v.minutes,0)}분</summary>{[...days].map(([day,m])=><p key={day}>{day} · {m}분</p>)}</details>}
   </section>;
 })}</div><aside><h2>최근 평가와 다음 과제</h2>
  <p>{limited?'마감일 기준 ':''}과제 {assignments.length}건 중 {assignments.filter(w=>w.submission_id).length}건 제출</p>
  {limited&&!practice.length&&<p>이 기간에 해당하는 과목별 최신 평가가 없어요.</p>}
  {practice.map(v=><article id={v.feedback_id} key={v.feedback_id} className="entry"><h3>{v.subject} {v.score}점 · {v.understanding}</h3><p>멘토 의견 · {v.body}</p><p>연습 제안 · {v.title}</p>
   <Row href={'/lessons?id='+v.lesson_id}>제출물과 평가 이력</Row></article>)}
  {limited&&<h3>전체 기록 기준 계획과 재추천</h3>}
  {s.plan&&<p>{s.plan.subject} 예상 {s.comparison.expected??'보류'} · 계획 이후 실측 {s.comparison.actual??'대기'} · 차이 {s.comparison.difference??'보류'}</p>}
  <button className="primary" disabled={task.busy} onClick={()=>task.run(async()=>answer(await api<RecommendationResult>('recommendations',{request_id:crypto.randomUUID()})))}>AI 피드백과 재추천</button>{task.status}
  {ai&&<p role="status">{ai.fallback?'AI 미사용 · 조건 기반':'AI 생성'} · {s.practice.map(v=>v.title).join(' · ')} {ai.answer}</p>}
  <Progress state={s}/><Row href="/recommendations">맞춤 추천 다시 보기</Row>
 </aside></div></>;
}
export function Study({page,me}:{page:string;me:Account}){
 const dash=useLoad<Dashboard>('reports'),work=useLoad<{items:Work[]}>('assignments');
 const s=dash.data,p=me.profile;
 const [goal,show]=useState('');
 return <>{dash.status}{work.status}{s&&work.data&&(page==='study'?<>
  <div className="studyPage"><div className="studyHead"><h2>현재 학습 목표</h2>
   {p&&'goal' in p&&<Form label="목표 저장" submit={async f=>{const name=value(f,'goal');await api('me',{...p,goal:name},'PATCH');show('목표를 저장했어요.');dash.reload()}}>
     <label>목표<input name="goal" required defaultValue={p.goal}/></label></Form>}{goal&&<p role="status">{goal}</p>}
   <Row href="/reports">학습 리포트 열기</Row><Row href="/roadmap">로드맵과 진학 계획</Row>
   </div><Schedule s={s} work={work.data.items}/><div className="studyScores"><Scores s={s} reload={dash.reload}/></div></div></>:<Report s={s} work={work.data.items}/>)}
 <Row href="/home">홈으로 돌아가기</Row></>;
}
