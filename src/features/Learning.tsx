'use client';
import Link from 'next/link';
import {useState} from 'react';
import {useRouter,useSearchParams} from 'next/navigation';
import {api,Form,Row,useTask} from '@/components/ui';
import {useLoad,value,dateLabel} from '@/components/data';
import {koreaTime} from '@/lib/contracts';
import {steps} from '@/lib/support';
import {amount} from './Published';
import type {Account} from '@/lib/account';
import {feedback,type Log,type Scenario,type simulate} from '@/lib/learning';
import type {Dashboard} from '@/server/learning';
import type {RecommendationResult as Rec} from '@/server/ai';
type Student=Extract<Account['profile'],{goal:string}>;
const plus=(n:number)=>n>0?'+'+n:String(n);
export function Progress({state:s}:{state:Dashboard}){
  const {done,count,percent,stage}=s.progress;
  return <Link className="progressLink" href="/roadmap">
    <span><strong>{percent===null?'첫 로드맵 만들기':percent+'%'}</strong><span>{stage?steps[stage-1]+' · '+stage+'/5':'5단계'}</span></span>
    <span className="rail" aria-hidden><i style={{width:(percent??0)+'%'}}/></span>
    <small>{count?`활동 ${count}개 중 ${done}개 완료`:'목표와 주당 학습 시간으로 시작합니다.'}</small>
  </Link>;
}
export function Today({state:s}:{state:Dashboard}){
  return <section className="todayBlock"><div className="sectionHead"><h2>오늘 할 일</h2><small>{dateLabel(s.today)}</small></div>
    {s.classes.map(c=><Row key={c.lesson_id} href={'/lessons?id='+c.lesson_id}>{koreaTime(c.starts_at)} · {c.subject}</Row>)}
    {s.due.map(t=><Row key={t.task_id} href={'/roadmap#task-'+t.task_id}>{t.title}</Row>)}
    {!s.classes.length&&!s.due.length&&<p>오늘은 예정된 수업과 활동이 없습니다.</p>}
    <Row href="/study">학습 일정 보기</Row></section>;
}
export function Updates({s}:{s:Dashboard}){
  const names:Record<string,string>={ticket:'문의 답변',comment:'새 답변',reaction:'새 공감',assignment:'수업 과제',feedback:'평가 변경',message:'수업 메시지',accepted:'멘토 수락',approved:'수업 승인',rejected:'신청 반려',cancelled:'신청 취소',completed:'수업 완료',requested:'새 신청'};
  return <section><h2>공지와 알림</h2>{s.announcements.map((a,i)=><p className="entry" key={i}>{a.body}</p>)}
    {s.notifications.map((n,i)=><Row key={i} href={n.kind==='ticket'?'/help':['comment','reaction'].includes(n.kind)?'/community?id='+n.source_id:['message','assignment','feedback'].includes(n.kind)?'/lessons?id='+n.source_id:n.kind.startsWith('support:')?'/support/'+n.source_id:'/mentors'}>{names[n.kind]??(n.kind.startsWith('support:')?'찜한 공고 변경':n.kind)}</Row>)}
    {!s.announcements.length&&!s.notifications.length&&<p>새 소식이 없어요.</p>}</section>;
}
export function Resources({s,rec,short=false}:{s:Dashboard;rec:Rec;short?:boolean}){
  const router=useRouter();
  const [subject,choose]=useState('');
  const params=useSearchParams(),focus=subject||params.get('subject')||s.subject||rec.subjects[0]||'수학';
  const items=rec.content.filter(c=>c.kind==='학습자료'&&c.subject===focus);
  const  level=s.levels.find(l=>l.subject===focus)?.level;
  const task=useTask();
  const anchor=params.get('resource');
  return <section><h2>과목별 학습 자료</h2>
    {!short&&<label>보완할 과목<select value={focus} onChange={e=>choose(e.target.value)}>{[...new Set([focus,...s.levels.map(x=>x.subject),...rec.subjects])].map(n=><option key={n}>{n}</option>)}</select></label>}
    <p>{focus} · {level??'미입력'} · {s.levels.find(l=>l.subject===focus)?.advice??'과목 목표를 확인하세요.'}</p>
    <Row href={'/mentors?subject='+encodeURIComponent(focus)}>{focus} 과외와 멘토 찾기</Row>
    {s.mentors.filter(m=>'subjects' in m.profile&&m.profile.subjects.includes(focus)).map(m=><Row key={m.mentor_id} href={'/mentors?id='+m.mentor_id+'&subject='+encodeURIComponent(focus)}>{'major' in m.profile&&m.profile.major} 멘토 · {focus} 지도</Row>)}
    {items.map(c=>{
      const ref=rec.evidence.find(e=>e.source_id===c.source_ids[0]);
      return short?<Row href={'/analysis?resource='+c.id+'&subject='+encodeURIComponent(focus)+'#materials'} key={c.id}>{c.title}</Row>:
      <details className="entry" key={c.id} open={anchor===c.id||undefined}><summary>{c.title}</summary>
        <p>{c.reason}</p><p>{ref?.provider} · 기준 {ref?.as_of}</p>{ref&&ref.mode!=='demo'&&<a href={ref.url} target="_blank" rel="noreferrer">강의 원문 열기</a>}
        <button disabled={task.busy} onClick={()=>task.run(async()=>{await api('tasks',{stage:2,title:c.title,day:s.today,source_resource_id:c.id});router.push('/roadmap')})}>학습 일정과 로드맵에 추가</button></details>;
    })}{task.status}
    {!items.length&&<p>이 과목과 일치하는 자료 근거가 없어요. 다른 과목을 선택해 보세요.</p>}
  </section>;
}
function Algebra(){
  const [x,change]=useState(1);
  const [hint,show]=useState('');
  return <Form label="풀이 제출" submit={async f=>{
    const answer=Number(value(f,'answer'));
    show(answer===2*x+3?'정답이에요. 다음 값도 구해 보세요.':'x에 '+x+'을 대입하고 2를 곱한 뒤 3을 더해 보세요.');
    if(answer===2*x+3)change(x+1);
  }}><label>y = 2x + 3 에서 x가 {x}일 때 y는?<input name="answer" type="number" required/></label>{hint&&<p role="status">{hint}</p>}</Form>;
}
export function Scores({s,reload}:{s:Dashboard;reload:()=>void}){
  const [editing,change]=useState<Log>(),[result,show]=useState('');
  return <section><h2>과목별 성취도</h2><p>{s.levels.some(l=>l.score!==null)?'첫 기록과 최근 점수 비교 · 100점 기준':'점수를 한 번 기록하면 과목별 분석이 시작됩니다.'}</p>
    {s.levels.map(l=><div className="level" key={l.subject}>
      <div><strong>{l.subject}</strong><span>{l.score===null?'미입력':l.score+'점 · '+l.level+(l.delta===null?'':' · '+plus(l.delta)+'점')}</span></div>
      {l.score!==null&&<meter aria-label={l.subject+' 점수'} value={l.score} max={100}/>}
      {l.score!==null&&<p>{l.advice}</p>}
      {l.points.map(log=><button className="textAction" key={log.study_log_id} disabled={log.assessment} onClick={()=>change(log)}>{log.day} · {log.score}점 {log.assessment?'멘토 평가':'정정'}</button>)}
    </div>)}
    <details><summary>교과 연습 문제 풀기</summary><Algebra/></details>
    <h2 id="practice">{editing?'기록 정정':'풀이와 학습 기록'}</h2>
    <Form key={editing?.study_log_id??'new'} label={editing?'정정 저장':'풀이 결과 저장'} submit={async f=>{
      const data={day:value(f,'day'),kind:value(f,'kind'),subject:value(f,'subject'),minutes:Number(value(f,'minutes')),
        score:value(f,'score')===''?null:Number(value(f,'score')),reflection:value(f,'reflection')};
      const response=await api<{feedback:string}>(editing?'study_logs/'+editing.study_log_id:'study_logs',data,editing?'PATCH':'POST');
      show(response.feedback);change(undefined);reload();
    }}>
      <div className="pair"><label>과목명<input name="subject" required defaultValue={editing?.subject??'수학'}/></label>
      <label>과제 유형<select name="kind" defaultValue={editing?.kind}>{['교과','논술','모의고사','학습'].map(k=><option key={k}>{k}</option>)}</select></label></div>
      <label>학습일<input name="day" type="date" required defaultValue={editing?.day??s.today}/></label>
      <div className="pair"><label>학습 시간(분)<input name="minutes" type="number" min="0" max="1440" required defaultValue={editing?.minutes}/></label>
      <label>성적(선택)<input name="score" type="number" min="0" max="100" step="any" defaultValue={editing?.score??''}/></label></div>
      <label>풀이와 개선할 점<textarea name="reflection" maxLength={1000} defaultValue={editing?.reflection}/></label>
    </Form>
    {editing&&<button onClick={()=>change(undefined)}>정정 취소</button>}
    {result&&<p role="status">{result}</p>}
    <details><summary>학습 이력 {s.logs.length}건</summary>{s.logs.map(l=><p key={l.study_log_id}>{l.day} · {l.subject} {l.kind} {l.minutes}분 · {feedback(l)}</p>)}</details>
  </section>;
}
function Survey({s,p,reload}:{s:Dashboard;p:Student;reload:()=>void}){
  const [message,set]=useState('');
  return <section><h2>나의 목표와 성향</h2>
    <Form label="분석 갱신" submit={async f=>{
      const concern=value(f,'concern');
      const profile={...p,grade:value(f,'grade'),region:value(f,'region'),interests:value(f,'interests'),goal:value(f,'goal'),needs:value(f,'needs')};
      await api('me',profile,'PATCH');
      const id=s.record?.record_id;
      await api('student_records'+(id?'/'+id:''),{goal:profile.goal,concern,style:value(f,'style'),notes:value(f,'notes')},id?'PATCH':'POST');
      set('관심 분야와 성향을 반영했어요.');reload();
    }}>
      <div className="pair"><label>학년<select name="grade" defaultValue={p.grade}>{[...new Set([p.grade,...Array.from({length:12},(_,i)=>i<6?'초'+(i+1):i<9?'중'+(i-5):'고'+(i-8))])].map(g=><option key={g}>{g}</option>)}</select></label>
      <label>지역<input name="region" defaultValue={p.region} required maxLength={80}/></label></div>
      <label>관심 분야<input name="interests" required defaultValue={p.interests}/></label>
      <label>진로 목표<input name="goal" required defaultValue={p.goal}/></label>
      <label>학습 성향<select name="style" defaultValue={s.record?.style}>{['탐구','실습','협업','개별'].map(v=><option key={v}>{v}</option>)}</select></label>
      <label>필요한 도움<input list="needs" name="needs" defaultValue={p.needs}/></label><datalist id="needs"><option>멘토링</option><option>학습 자료</option><option>장학금</option></datalist>
      <label>진로 고민<textarea name="concern" maxLength={500} defaultValue={s.record?.concern}/></label>
      <label>학생부 활동 요약<textarea name="notes" maxLength={1500} defaultValue={s.record?.notes}/></label><small>이름, 연락처, 원본 학생부는 입력하지 마세요.</small>
    </Form>{message&&<p role="status">{message}</p>}</section>;
}
type Comparison={base:ReturnType<typeof simulate>;change:ReturnType<typeof simulate>};
function PlanEditor({p,s,rec,reload}:{p:Student;s:Dashboard;rec:Rec;reload:()=>void}){
  const query=useSearchParams();
  const [school,chooseSchool]=useState(rec.universities.find(u=>u.title===query.get('school'))?.title??s.plan?.school??'');
  const [major,chooseMajor]=useState(rec.majors.find(m=>m.title===query.get('major'))?.title??s.plan?.major??'');
  const selectedSchool=rec.universities.find(u=>u.title===school&&u.tuition);
  const selectedField=rec.majors.find(u=>u.title===major&&u.fieldMention);
  const [comparison,show]=useState<Comparison>();
  const [message,set]=useState('');
  const base:Scenario=s.plan??{goal:p.goal,year:Number(s.today.slice(0,4))+1,school:'',major:'',subject:s.subject??'수학',target:80,track:'수시',hours:5,exam_date:null};
  return <section><h2>목표와 진학 계획</h2>
    <p>기준은 {s.plan?'저장한 계획':'비교용 초기 설정'}이에요. 예상치는 실제 기록에 반영되지 않아요.</p>
    <Form label="기준과 변경 계획 비교" submit={async f=>{
      const change={goal:value(f,'goal'),year:Number(value(f,'year')),school:value(f,'school'),major:value(f,'major'),track:value(f,'track'),
        subject:value(f,'subject'),hours:Number(value(f,'hours')),target:Number(value(f,'target')),exam_date:value(f,'exam')||null};
      const {goal,year,school,major,track,subject,hours,target,exam_date}=base;
      show(await api<Comparison>('simulations',{base:{goal,year,school,major,track,subject,hours,target,exam_date},change}));set('');
    }}>
      <label>직업 목표<input name="goal" defaultValue={base.goal} required/></label>
      {rec.published&&<>
        <datalist id="schools">{rec.universities.map(u=><option key={u.id} value={u.title}>{u.region}</option>)}</datalist>
        <datalist id="majorNames">{rec.majors.map(m=><option key={m.id} value={m.title}/>)}</datalist>
        <p className="caption">대학별 평균등록금과 학과 명칭은 각각 검색할 수 있어요. 학교별 개설 여부는 입학처 요강에서 확인해 주세요.</p>
      </>}
      <div className="pair"><label>목표 학교<input name="school" list={rec.published?'schools':undefined} value={school} onChange={e=>{chooseSchool(e.target.value);show(undefined)}}/></label>
      <label>목표 학과<input name="major" list={rec.published?'majorNames':undefined} value={major} onChange={e=>{chooseMajor(e.target.value);show(undefined)}}/></label>
      {selectedSchool&&<p className="caption">{school} · {selectedSchool.year}년 평균등록금 {amount(selectedSchool)}{Number(selectedSchool.tuition)===0?' (원문 기준, 면제 여부 미확인)':''}</p>}
      {selectedField&&<Link href={'/support?q='+encodeURIComponent(major)}>관련 학자금 보기</Link>}
      <label>학년도<input name="year" type="number" required defaultValue={base.year}/></label>
      <label>전형<select name="track" defaultValue={base.track}><option>수시</option><option>정시</option></select></label>
      <label>집중 과목<input name="subject" required defaultValue={base.subject}/></label>
      <label>주당 학습 시간<input name="hours" type="number" min="0" max="168" step=".5" required defaultValue={base.hours}/></label>
      <label>목표 점수<input name="target" type="number" min="0" max="100" required defaultValue={base.target}/></label>
      <label>시험일<input name="exam" type="date" defaultValue={base.exam_date??''}/></label></div>
    </Form>
    {comparison&&<><div className="pair compare">{[comparison.base,comparison.change].map((v,i)=><div key={i}>
      <h3>{i?'변경 계획':'기준 계획'}</h3><strong>{v.year} {v.track}</strong><p>{v.school} {v.major} · {v.subject} 주 {v.hours}시간</p>
      {v.evidence.map(e=><p key={e.id}>{e.school} {e.major} · {e.criterion}<br/>{e.version} · {e.location} {e.source_mode==='demo'?'가상 요강':<a target="_blank" rel="noreferrer" href={e.source_url}>원문</a>}</p>)}
      {!v.evidence.length&&<p>모집요강 확인 필요</p>}
      <p>{v.work}</p><p>목표 {v.target}점 · 자료 {v.materials}건</p>{v.forecast!==null&&<strong>예상 {v.forecast}점</strong>}<p>{v.assumption}</p>
    </div>)}</div><Form label="변경 계획으로 로드맵 생성" submit={async()=>{
      const {goal,year,school,major,track,subject,hours,target,exam_date}=comparison.change;
      const r=await api<{fallback:boolean}>('plans',{goal,year,school,major,track,subject,hours,target,exam_date});
      set((r.fallback?'조건 검색 · AI 미사용':'AI 생성')+' · 로드맵을 저장했어요.');reload();
    }}><small>완료한 활동과 직접 추가한 활동은 유지해요.</small></Form></>}
    {message&&<p role="status">{message}</p>}
    {s.comparison.difference!==null&&<p>이전 예상 {s.comparison.expected}점 · 실측 {s.comparison.actual}점 · 차이 {plus(s.comparison.difference)}점</p>}
  </section>;
}
function Guidance(){
  return <section><h2>진학 상담</h2><div className="choices">
    {['원서','자기소개서','면접','진학 후 적응'].map(t=><Link key={t} href={'/recommendations?topic='+encodeURIComponent(t)}>{t}</Link>)}</div>
    <details><summary>해외에서 한국으로 진학하기</summary><p>기관이 제공하는 공식 안내로 이동해요. 별도 제휴는 없어요.</p>
      {Object.entries({'한국어 · 세종학당':'www.iksi.or.kr','한국 대학 · 한국유학종합시스템':'www.studyinkorea.go.kr','장학 · 한국유학종합시스템':'www.studyinkorea.go.kr','비자 · 대한민국 비자포털':'www.visa.go.kr','취업 · 고용24':'www.work24.go.kr'}).map(([name,host])=><a key={name} className="row" href={'https://'+host+'/'} target="_blank" rel="noreferrer">{name} ↗</a>)}
    </details>
  </section>;
}
function Roadmap({s,p,rec,reload}:{s:Dashboard;p:Student;rec:Rec;reload:()=>void}){
  const task=useTask();
  return <div className="columns"><div><h2>{s.plan?.goal??p.goal}</h2><Progress state={s}/>
    {s.practice.map(x=><Row key={x.feedback_id} href={'/reports#'+x.feedback_id}>평가 {x.score}점 · {x.title}</Row>)}
    {!s.tasks.length&&<p>아직 연결된 목록이 없어요. 계획을 비교하거나 직접 활동을 추가해 보세요.</p>}
    <ol className="road">{steps.map((title,i)=>{
      const list=s.tasks.filter(t=>t.stage===i+1);
      return <li key={title}><h3>{i+1}. {title}<small>{list.length&&list.every(t=>t.done)?'완료':s.progress.stage===i+1?'진행 중':'대기'}</small></h3>
        {list.map(t=>{
          const source=rec.evidence.find(e=>e.source_id===t.source_id);
          const res=rec.content.find(e=>e.id===t.source_resource_id);
          return <div className="entry" key={t.task_id} id={'task-'+t.task_id}>
            {t.source_opportunity_id?<Row href={'/support/'+t.source_opportunity_id}>{title} · {t.title}</Row>:res?<Row href={'/analysis?resource='+res.id+'&subject='+encodeURIComponent(res.subject??'')+'#materials'}>{res.title}</Row>:<strong>{t.title}</strong>}
            <p>{t.day} {source&&<>· {source.provider} · {source.as_of} {source.mode!=='demo'&&<a href={source.url} target="_blank" rel="noreferrer">근거 원문</a>}</>}</p>
            <button className="textAction" disabled={task.busy} onClick={()=>task.run(async()=>{await api('tasks/'+t.task_id,{done:!t.done},'PATCH');reload()})}>{t.done?'완료 취소':'활동 완료'}</button>
          </div>;
        })}</li>;
    })}</ol>{task.status}
    <details><summary>활동 직접 추가</summary><Form label="활동 추가" submit={async f=>{
      await api('tasks',{title:value(f,'title'),stage:Number(value(f,'stage')),day:value(f,'day')});reload();
    }}>
      <label>활동 이름<input name="title" maxLength={200} required/></label><label>활동 날짜<input name="day" type="date" defaultValue={s.today} required/></label>
      <label>단계<select name="stage">{steps.map((t,i)=><option value={i+1} key={t}>{t}</option>)}</select></label>
    </Form></details><Row href="/analysis#materials">추천 강의와 자료 추가</Row><Row href="/support">지원 공고 추가</Row>
    </div><div><PlanEditor p={p} s={s} rec={rec} reload={reload}/><Guidance/></div></div>;
}
export function Learning({page,profile}:{page:string;profile:Student}){
  const dash=useLoad<Dashboard>('home');
  const rec=useLoad<Rec>('recommendations',{preview:true});
  const reload=()=>{dash.reload();rec.reload()};
  const s=dash.data,r=rec.data;
  if(!s||!r)return <>{dash.status}{rec.status}</>;
  return <>{page==='roadmap'?<Roadmap p={profile} s={s} rec={r} reload={reload}/>:page==='notifications'?<Updates s={s}/>:<>
    <div className="analysisIntro"><p className="lead">{s.summary}</p><Link href="/recommendations?chat=1">AI 상담 시작하기</Link></div>{s.record&&<p>내가 정리한 활동 · {s.record.notes||'미입력'}</p>}{!r.published&&<p>{r.fallback?'조건 검색 · AI 미사용':'AI 생성'} · {r.answer}</p>}
    <div className="columns"><div><Scores s={s} reload={reload}/>
      <div id="materials">{!r.published||r.content.some(x=>x.kind==='학습자료')?<Resources s={s} rec={r}/>:<p>현재 등록된 과목별 학습 자료가 없습니다.</p>}</div>
      <Row href="/recommendations">추천 직업과 학과 비교</Row><Row href="/mentors">멘토 매칭</Row>
      <Row href="/support?category=대외활동">대외활동 찾기</Row><Row href="/roadmap">진학 비교와 로드맵</Row></div>
      <div><Survey s={s} p={profile} reload={reload}/><Guidance/></div></div>
  </>}<Row href="/home">홈으로 돌아가기</Row></>;
}
