'use client';
import {useEffect,useRef,useState} from 'react';
import {ArrowUpRight,BookOpen,BriefcaseBusiness,ChevronRight,Compass,GraduationCap,SlidersHorizontal} from 'lucide-react';
import {api,Empty,Form,Row,useTask} from '@/components/ui';
import Link from 'next/link';
import {useSearchParams} from 'next/navigation';
import {Resources} from './Learning';
import {Published,FundingPreview,Tuition} from './Published';
import {useLoad} from '@/components/data';
import type {Dashboard} from '@/server/learning';
import {deadline} from '@/lib/support';
import type {Account} from '@/lib/account';
import type {RecommendationResult as Result} from '@/server/ai';

const choices=['추천 직업','추천 학과','추천 진로경로'];
type Source=Result['evidence'][number];
function Reference({source}:{source?:Source}){
  if(!source)return null;
  return <div className="source"><span>{source.provider} · 기준 {source.as_of}{source.version!==source.as_of&&' · '+source.version}</span>
    {source.mode==='demo'?<span>가상 예시 · 원문 연결 안 함</span>:<a href={source.url} target="_blank" rel="noopener noreferrer">원문 확인 <ArrowUpRight aria-hidden size={16}/></a>}
  </div>;
}
function Compare({data}:{data:Result}){
  const [tab,setTab]=useState(0);
  const [selected,setSelected]=useState([0,0,0]);
  const panels=[data.careers,data.majors,data.groups.flatMap(g=>g.cases.filter(c=>c.summary.activity).map(c=>({
    id:c.case_id,kind:'경로',title:c.summary.activity,reason:c.summary.major+' · '+c.summary.goal,score:c.score,source_ids:[c.source_id]
  })))];
  const current=panels[tab],entry=current[selected[tab]];
  const source=(id:string)=>data.evidence.find(r=>r.source_id===id);
  return <>
    <div className="recTabs" role="group" aria-label="추천 보기">{choices.map((name,i)=>
      <button key={name} aria-pressed={i===tab} onClick={()=>setTab(i)}>{name}</button>)}</div>
    <div className="recBox">
      {current.length>1&&<div className="recOptions">{current.map((item,i)=><button key={item.id} aria-pressed={i===selected[tab]}
        onClick={()=>setSelected(selected.map((n,j)=>j===tab?i:n))}>{item.title}</button>)}</div>}
      {entry?<div aria-live="polite" className="recChosen"><h2>{entry.title}</h2>
        {data.cases.filter(c=>c.case_id===entry.id).map(c=><div className="recTags" key={c.case_id}>{[c.summary.career_group,c.summary.style,c.summary.major].filter(Boolean).map((t,i)=><span key={i}>{t}</span>)}</div>)}
        <p>{entry.reason}</p>
        {data.cases.filter(c=>c.case_id===entry.id).map(c=><p key={c.case_id}>{c.summary.activity} · {data.roadmap.filter(r=>r.title.includes(c.summary.major)&&c.summary.major).map(r=>r.title).join(', ')||'관련 학교 요강 확인 필요'}</p>)}
        {data.cases.some(c=>c.case_id===entry.id)&&<p>사례 유사도 {Math.round(entry.score*100)}%</p>}
        <details><summary>자세히 보기</summary>
          {data.cases.filter(c=>c.case_id===entry.id).map(c=><div key={c.case_id}>
            <p>{[c.summary.career_group,c.summary.major,c.summary.goal,c.summary.activity].filter(Boolean).join(' · ')}</p>
            <p>{Object.entries(c.components).map(([k,v])=>k+' '+(v===null?'미입력':Math.round(v*100)+'%')).join(' · ')}</p>
          </div>)}
          <Reference source={source(entry.source_ids[0])}/>
        </details></div>:<p>비교할 자료가 없어요. 관심 분야와 목표를 바꿔 보세요.</p>}
    </div>
    <section><h2>관련 직군</h2>
      <p className="caption">비슷한 사례 {data.cases.length}건의 유사도를 직군별로 더했어요. 점수는 예측 정확도나 합격 가능성을 뜻하지 않아요.</p>
      {data.groups.map((g,i)=><details className="groupItem" key={g.name}><summary>
        <BriefcaseBusiness aria-hidden size={20}/><strong>{g.name}</strong><span>합계 {Number(g.score.toFixed(3))}</span><ChevronRight aria-hidden size={18}/></summary>
        {g.cases.map(c=><div className="entry" key={c.case_id}><strong>{c.summary.goal||g.name} · {Math.round(c.score*100)}%</strong>
          <p>{[c.summary.major,c.summary.activity].filter(Boolean).join(' · ')}</p><p>{c.reason}</p>
          <Reference source={source(c.source_id)}/></div>)}
        {i===0&&<p className="caption">공통점이 있는 사례의 유사도 합계가 가장 높아요.</p>}
      </details>)}
      {!data.groups.length&&<p>공통점을 찾지 못했어요. 관심 분야나 과목을 더 알려 주세요.</p>}
    </section>
    {data.cases.length>0&&<details><summary>비교한 사례 {data.cases.length}건과 계산 기준</summary>
      <p>성취도·성향·관심·목표 중 양쪽에 정보가 있는 항목만 비교해 평균을 냈어요. 학습 지원 필요는 직군 점수에 쓰지 않아요.</p>
      {data.cases.map(c=><div key={c.case_id} className="entry">{c.summary.goal||c.summary.career_group} · {Math.round(c.score*100)}%<Reference source={source(c.source_id)}/></div>)}
    </details>}
  </>;
}
function Answer({data}:{data:Result}){
  return <section className="answer" aria-label="추천 근거와 계획"><h2>{data.fallback?'조건 검색 · AI 미사용':'AI 생성 · 근거 확인'}</h2>
    <p>{data.answer}</p>
    {data.funding?.map(c=><div key={c.id} className="entry"><Row href={c.href}>{c.label} · {c.title}</Row><p>{c.fact}</p><Reference source={c.source}/></div>)}
    {data.selected_ids.map(id=><div key={id} className="entry"><strong>{data.evidence.find(s=>s.source_id===id)?.title}</strong>
      <Reference source={data.evidence.find(s=>s.source_id===id)}/></div>)}
    {data.questions.map(q=><p key={q}>{q}</p>)}
    {!!data.plan.length&&<details><summary>5단계 계획 초안</summary><ol>{data.plan.map(p=><li key={p.step}><strong>{p.step}. {p.title}</strong>
      <p>{p.detail}</p><Reference source={data.evidence.find(s=>s.source_id===p.source_id)}/></li>)}</ol></details>}
  </section>;
}

type Inputs={interests:string[];goals:string[];style?:string;math_score?:number;language_score?:number;question:string;topic?:string};
function Materials({data}:{data:Result}){
  const [filter,setFilter]=useState('');
  const [visible,setVisible]=useState(10);
  const keyword=filter.trim().normalize('NFKC').toLowerCase();
  const all=[...data.content,...(data.published?[]:data.universities),...data.qualifications,...data.roadmap];
  const results=keyword?all.filter(item=>[item.title,item.kind,item.reason,item.subject,item.amount].join(' ').normalize('NFKC').toLowerCase().includes(keyword)):all;
  const sources=new Map(data.evidence.map(ref=>[ref.source_id,ref]));
  return <section><h2><BookOpen aria-hidden/> 함께 볼 자료</h2>
    {all.length>10&&<label>자료 검색<input type="search" value={filter} onChange={event=>{setFilter(event.target.value);setVisible(10)}} placeholder="과목이나 대학 이름을 검색하세요"/></label>}
    {results.slice(0,visible).map(item=><details className="entry" key={item.id}><summary>{item.kind} · {item.title}</summary>
      <p>{item.reason}</p>{item.amount&&<p>{item.amount}</p>}<Reference source={sources.get(item.source_ids[0])}/></details>)}
    {!results.length&&<p role="status">{all.length?'일치하는 자료가 없어요. 검색어를 바꿔 보세요.':'확인된 추가 자료가 없어요.'}</p>}
    {results.length>visible&&<button onClick={()=>setVisible(n=>n+10)}>자료 더 보기 ({visible}/{results.length})</button>}
    {!!data.subjects.length&&<Row href={'/mentors?subject='+encodeURIComponent(data.subjects[0]!)}>관련 과목으로 멘토 찾기 · {data.subjects.join(', ')}</Row>}
  </section>;
}
function Explorer({profile}:{profile:Extract<Account['profile'],{goal:string}>}){
  const [data,setData]=useState<Result>(),[failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
  const [input,setInput]=useState<Inputs>();
  const dashboard=useLoad<Dashboard>('home');
  const topic=useSearchParams().get('topic');
  const more=useTask();
  const latest=useRef(0);
  const pending=useRef<{body:string;id:string}|null>(null);
  const feedback=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    let active=true;
    api<Result>('recommendations',{preview:true}).then(value=>{if(active)setData(value)}).catch(()=>{if(active)setFailed(true)});
    return ()=>{active=false};
  },[attempt]);
  async function send(form:FormData){
    const get=(name:string)=>String(form.get(name)??'').trim();
    const score=(name:string)=>get(name)===''?undefined:Number(get(name));
    const next:Inputs={goals:[get('goal')],interests:[get('interests')],style:get('style')||undefined,
      math_score:score('math'),language_score:score('language'),question:get('question')};
    if(next.question)next.topic=get('topic');
    const n=++latest.current;
    const body=JSON.stringify(next);
    if(pending.current?.body!==body)pending.current={body,id:crypto.randomUUID()};
    const result=await api<Result>(next.topic?'consultations':'recommendations',{...next,request_id:pending.current.id});
    if(n!==latest.current)return;
    pending.current=null;
    setData(result);setInput(next);
    requestAnimationFrame(()=>feedback.current?.focus());
  }
  if(failed)return <div role="alert"><p>추천을 불러오지 못했어요.</p><button onClick={()=>{setFailed(false);setAttempt(n=>n+1)}}>다시 시도</button></div>;
  if(!data)return <p role="status">추천 자료 검색 중…</p>;
  return <div className={data.published?'recommend fromFile':'recommend'}>
    <div><div className="recLead"><Compass size={20} aria-hidden/><span>{input?.goals[0]??profile.goal} · {input?.interests[0]??profile.interests}</span>
        <a href="#recommend-goal">목표 수정</a></div>
      {data.published?<Published key={data.request_id} data={data}/>:<Compare key={data.request_id} data={data}/>}
      {!data.published&&data.universities.some(i=>i.tuition)&&<section className="published"><h2>대학·등록금</h2>
        <Tuition key={data.request_id} list={data.universities.filter(i=>i.tuition)} data={data}/></section>}
      {data.published&&<FundingPreview/>}
      {(!data.published||data.total>0)&&<section><h2><GraduationCap aria-hidden/> 신청 후보 {data.total}건</h2>
        {data.opportunities.map(item=><Row key={item.id} href={'/support/'+item.id}><span>{item.title}<small>{item.benefit} · {deadline(item.deadline)}</small></span></Row>)}
        {data.next_cursor&&<button disabled={more.busy} onClick={()=>more.run(async()=>{
          const current=latest.current;
          const result=await api<Result>(input?.topic?'consultations':'recommendations',{...input,cursor:data.next_cursor,preview:true});
          if(current!==latest.current)return;
          setData({...data,opportunities:[...new Map([...data.opportunities,...result.opportunities].map(o=>[o.id,o])).values()],next_cursor:result.next_cursor});
        })}>공고 더 보기</button>}{more.status}
        <Row href="/support">지원정보에서 조건 바꾸기</Row>
      </section>}
      {dashboard.data&&(!data.published||data.content.some(i=>i.kind==='학습자료'))&&<Resources s={dashboard.data} rec={data}/>}
      {(!data.published||data.content.length+data.qualifications.length+data.roadmap.length>0)&&<Materials key={'materials-'+data.request_id} data={data}/>}
    </div>
    <div className="recSide">
      {(data.published||data.universities.some(i=>i.tuition))&&<div className="coachPrompt"><h2>전공 선택이 어렵다면</h2>
        <Link className="primary" href="/recommendations?chat=1">AI 상담 시작하기</Link></div>}
      <section className="adjust"><h2><SlidersHorizontal aria-hidden size={20}/> 목표와 질문</h2>
      <p className="caption">이번 검색에만 적용됩니다. 개인정보는 입력하지 마세요.</p>
      <Form label="추천 다시 받기" submit={send}>
        <label>직업 목표<input id="recommend-goal" name="goal" defaultValue={profile.goal} required maxLength={200}/></label>
        <label>관심 분야<input name="interests" defaultValue={profile.interests} required maxLength={200}/></label>
        <details><summary>학습 성향과 과목 점수 입력</summary>
          <label>학습 성향<input name="style" placeholder="예시 · 실습, 탐구" maxLength={80}/></label>
          <div className="conditions">{['수학','국어'].map((label,i)=><label key={label}>{label} 점수<input name={i?'language':'math'} type="number" min="0" max="100"/></label>)}</div>
        </details>
        <label>상담 주제<select name="topic"><option>진로</option><option>학습</option><option>지원정보</option></select></label>
        <label>추가 질문 (선택)<input name="question" defaultValue={topic?topic+' 준비를 어떻게 할까요?':''} maxLength={500} placeholder="웹 개발을 공부하려면 어떤 학과가 좋을까요?"/></label>
      </Form><Row href="/me">내 정보 수정하기</Row>
    </section>
    <div ref={feedback} tabIndex={-1} aria-live="polite">
      {(!data.published||input)?<Answer data={data}/>:<details><summary>추천 근거와 다음 활동</summary><Answer data={data}/></details>}
    </div>
    </div>
  </div>;
}
export function Recommendations({me}:{me:Account}){
  const p=me.profile;
  return <>{p&&'goal' in p&&me.allowed.includes('profile')?<Explorer profile={p}/>:
    <Empty title="추천을 받으려면 본인인증과 프로필 동의를 확인해 주세요." href="/me" label="마이페이지로 이동"/>}
    <Row href="/home">홈으로 돌아가기</Row></>;
}
