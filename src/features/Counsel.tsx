'use client';
import Link from 'next/link';
import {useRef,useState} from 'react';
import {ArrowRight,ArrowUp,ChevronRight} from 'lucide-react';
import {api,Empty,Form,useTask} from '@/components/ui';
import type {Account} from '@/lib/account';
import {koreaDay,steps} from '@/lib/support';
import type {CounselReply} from '@/server/ai/counsel';

type Turn={question:string;reply:CounselReply};
function Keep({reply:r}:{reply:CounselReply}){
  const [saved,setSaved]=useState(false);
  const title=r.intent==='학습 계획'?'틀린 문제를 다시 풀고 처음 막힌 부분 기록':
    r.intent==='등록금'?'희망 대학 평균등록금 비교':r.intent==='멘토 찾기'?'멘토에게 물어볼 문제 정리':
    r.intent==='학자금'?'학자금 지원 자격과 신청 기간 확인':r.intent==='면접 준비'?'진로를 선택한 계기와 경험 정리':
    r.intent==='다음 활동'||r.generated?r.message:[r.cards.map(c=>c.title).join(' · '),'관심 전공 조사'].filter(Boolean).join(' — ');
  if(saved)return <Link className="kept" href="/roadmap">저장한 활동 보기 <ChevronRight size={16} aria-hidden/></Link>;
  return <details className="saveTalk"><summary>로드맵에 활동 추가</summary>
    <Form label="활동 저장" submit={async f=>{
      await api('tasks',{title:f.get('title'),day:f.get('day'),stage:Number(f.get('stage'))});setSaved(true);
    }}>
      <label>활동 이름<input name="title" maxLength={200} required defaultValue={title.slice(0,200)}/></label>
      <div className="pair"><label>활동 날짜<input type="date" name="day" required defaultValue={koreaDay(new Date())}/></label>
        <label>단계<select name="stage" defaultValue={r.intent==='학습 계획'?2:r.intent==='다음 활동'?3:r.intent==='등록금'?4:1}>
          {steps.map((s,i)=><option value={i+1} key={s}>{s}</option>)}</select></label></div>
    </Form>
  </details>;
}
function Response({reply:r}:{reply:CounselReply}){
  return <div className="advice">
    <strong className="speaker">{r.generated?'AI 답변':r.unavailable?'AI 연결 실패 · 자료 검색 결과':'자료 검색 결과 · AI 미사용'}</strong>
    <p>{r.message}</p>
    {r.funding?.map(c=><div className="entry" key={c.id}><Link href={c.href}>{c.title} · {c.label}</Link>
      <p>{c.fact}</p><p className="caption">{c.source.provider} · 기준일 {c.source.as_of}</p></div>)}
    {r.cards.length>0&&<div className="talkRefs">{r.cards.map(c=><details key={c.id}>
      <summary><strong>{c.title}</strong><span>근거 보기</span></summary>
      <p>{c.fact}</p>
      <p className="caption">{c.source.provider} · 기준 {c.source.as_of} {c.source.mode==='demo'?' · 가상 자료':
        <a href={c.source.url} target="_blank" rel="noreferrer noopener">원문</a>}</p>
      <div className="talkLinks">{c.example&&<Link href={'/support/'+c.example}>관련 학자금</Link>}
        <Link href={c.href}>{c.label} <ArrowRight aria-hidden size={15}/></Link></div>
    </details>)}</div>}
    <div className="talkResult"><Link href={r.link}>{r.action} <ChevronRight size={16} aria-hidden/></Link><Keep reply={r}/></div>
    {r.next&&<p className="askNext">{r.next}</p>}
  </div>;
}
export function Counsel({me,demo}:{me:Account;demo:boolean}){
  const [turns,update]=useState<Turn[]>([]);
  const [draft,write]=useState('');
  const task=useTask();
  const retry=useRef<{question:string;id:string} | null>(null);
  const editor=useRef<HTMLTextAreaElement>(null);
  const latest=useRef<HTMLElement>(null);
  const p=me.profile&&'goal' in me.profile?me.profile:null;
  if(!p||!me.allowed.includes('profile'))return <Empty href="/me" title="진로 상담에는 프로필 동의와 목표가 필요합니다." label="프로필 확인"/>;
  const last=turns.at(-1)?.reply;
  const starters=['나에게 맞는 전공은?','공부 계획을 세우고 싶어','지금 받을 수 있는 장학금은?'];
  function ask(value:string){
    const question=value.trim();
    if(!question||task.busy)return;
    write(question);
    if(retry.current?.question!==question)retry.current={question,id:crypto.randomUUID()};
    const request_id=retry.current.id;
    void task.run(async()=>{
      const reply=await api<CounselReply>('consultations',{request_id,topic:'진로',question,
        dialogue:{previous:last?.intent,focus:last?.focus??[]}});
      retry.current=null;
      update(prev=>[...prev,{question,reply}]);write('');
      requestAnimationFrame(()=>{latest.current?.focus({preventScroll:true});latest.current?.scrollIntoView({block:'start'})});
    });
  }
  return <div className="counsel">
    <div className="talkTop"><h1>AI 진로 상담</h1>
      {last?<button disabled={task.busy} onClick={()=>{update([]);write('');retry.current=null;editor.current?.focus()}}>새 상담</button>:<Link href="/home">홈으로</Link>}
    </div>
    {!last&&<div className="talkIntro"><h2>어떤 점이 고민인가요?</h2>
      <p>현재 목표는 <strong>{p.goal}</strong>입니다. <Link href="/analysis">목표 수정</Link></p>
      <div className="starterQuestions">{starters.map(q=><button key={q} onClick={()=>ask(q)} disabled={task.busy}>{q}<ArrowRight aria-hidden size={17}/></button>)}</div>
    </div>}
    {turns.map(({question,reply},i)=><article className="turn" key={reply.request_id} tabIndex={-1} aria-label={'상담 '+(i+1)} ref={i===turns.length-1?latest:null}>
      <p className="studentAsk">{question}</p><Response reply={reply}/>
    </article>)}
    {last&&<div className="followups" aria-label="이어 묻기">{last.suggestions.map(q=><button key={q} disabled={task.busy} onClick={()=>ask(q)}>{q}</button>)}</div>}
    <div className="composer">
      {task.busy?<p role="status">관련 자료 확인 중…</p>:task.status}
      <form onSubmit={e=>{e.preventDefault();ask(draft)}}>
        <textarea rows={2} maxLength={500} required ref={editor} value={draft} onChange={e=>write(e.target.value)}
          aria-label="상담 질문" placeholder={last?'이어서 질문하세요':'궁금한 점을 직접 적어도 됩니다'}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();ask(draft)}}}
          readOnly={task.busy}/>
        <button className="primary" type="submit" disabled={!draft.trim()||task.busy} aria-label={task.error?'다시 보내기':'질문 보내기'}><ArrowUp size={20} aria-hidden/></button>
      </form>
      <small>{demo?'시연 모드에서는 AI 대신 등록된 자료와 학습 기록을 사용합니다. ':''}이름과 연락처는 입력하지 마세요. 대화는 이 화면에서만 유지됩니다.</small>
    </div>
  </div>;
}
