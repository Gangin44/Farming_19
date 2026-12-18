'use client';
import {useEffect,useRef,useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {api,Form,Row,useTask} from '@/components/ui';
import {useLoad,value} from '@/components/data';
import type {Grade,Lesson,Material,Work} from '@/lib/classroom';
import {koreaTime,type Actor} from '@/lib/contracts';
import type {Log} from '@/lib/learning';
import {MatchRows} from './Matching';
import {CenterGuide} from './Support';
import {Room} from './Room';

async function upload(path:string,f:FormData,assignment_id?:string){
 const file=f.get('file');
 if(!(file instanceof File)||!file.size){if(!assignment_id)throw Error('전송할 파일을 선택해 주세요.');return}
 if(file.size>10485760)throw Error('10MB 이하의 파일을 선택하세요.');
 const {url}=await api(path+'/files',{mime:file.type,bytes:file.size,assignment_id});
 const res=await fetch(url,{method:'PUT',body:file});
 if(!res.ok)throw Error('업로드에 실패했어요. 파일의 형식과 수업 상태를 확인하세요.');
}
function Download({file,path}:{file:Material;path:string}){
 const task=useTask();
 return <><button className="textAction" disabled={task.busy} onClick={()=>task.run(async()=>{
   const {url}=await api(path+'/files/'+file.file_id);
   const res=await fetch(url);if(!res.ok)throw Error('열람 시간이 만료됐어요. 다시 요청하세요.');
   const a=document.createElement('a');a.href=URL.createObjectURL(await res.blob());a.download='lesson-'+file.file_id.slice(0,6)+'.'+file.mime.split('/')[1];a.click();
   setTimeout(()=>URL.revokeObjectURL(a.href),5000);
 })}>자료 받기 · {file.mime.split('/')[1]} {Math.ceil(file.bytes/1024)}KB</button>{task.status}</>;
}
function Attach(){return <label>첨부 자료 (PDF, PNG, JPG · 최대 10MB)<input name="file" type="file" accept="image/png,image/jpeg,application/pdf"/></label>}
function GradeView({w,path,mentor,reload}:{w:Work;path:string;mentor:boolean;reload:()=>void}){
 const [view,toggle]=useState(false);
 const a=w.grade,url=path+'/feedback'+(a?'/'+a.feedback_id:'');
 const history=useLoad<{items:Grade[]}>(a&&view?url+'/revisions':'');
 return <>{a&&<><h3>평가 {a.score}점 · {a.understanding}</h3><p>{a.body}</p>
  <details onToggle={e=>toggle(e.currentTarget.open)}><summary>평가 이력 {a.revision}회</summary>{history.status}
   {history.data?.items.map(g=><p key={g.revision}>{g.revision}차 · {g.previous_score!=null&&g.previous_score+'점 → '}{g.score}점 · {g.understanding} · {g.body}</p>)}</details></>}
  {mentor&&<details key={a?.revision??0} open={!a}><summary>{a?'평가 정정':'평가하기'}</summary>
   <Form label={a?'정정 저장':'평가 저장'} submit={async f=>{
    await api(url,{...(a?{revision:a.revision}:{submission_id:w.submission_id}),score:Number(value(f,'score')),understanding:value(f,'understanding'),body:value(f,'body')},a?'PATCH':'POST');history.reload();reload();
   }}><div className="pair"><label>점수<input type="number" name="score" required min="0" max="100" defaultValue={a?.score}/></label>
    <label>이해도<select name="understanding" defaultValue={a?.understanding}>{['기초','이해','응용'].map(k=><option key={k}>{k}</option>)}</select></label></div>
    <label>지도 의견<textarea required name="body" defaultValue={a?.body}/></label></Form></details>}</>;
}
function Assignments({s,path,mentor,reload}:{s:Lesson;path:string;mentor:boolean;reload:()=>void}){
 const [revision,next]=useState(0);
 return <section><h2>과제와 피드백</h2>
  {mentor&&<details key={revision}><summary>새 과제 등록</summary><Form label="과제 등록" submit={async f=>{
    await api(path+'/assignments',{title:value(f,'title'),due_at:new Date(value(f,'due')+':00+09:00').toISOString()});next(n=>n+1);reload();
  }}><label>과제 내용<input name="title" required maxLength={150}/></label><label>제출 기한 (한국 시간)<input type="datetime-local" name="due" required/></label></Form></details>}
  {s.assignments.length===0&&<p>등록된 과제가 없어요.</p>}
  {s.assignments.map(w=><article className="entry" key={w.assignment_id}><h3>{w.title}</h3>{w.due_at&&<p>{koreaTime(w.due_at)}까지</p>}
   {s.files.filter(f=>f.assignment_id===w.assignment_id).map(f=><Download key={f.file_id} file={f} path={path}/>)}
   {w.submission_id?<><p>제출 완료 · {w.answer}</p><GradeView w={w} path={path} mentor={mentor} reload={reload}/></>:mentor?<p>제출 대기</p>:
    <Form label="과제 제출" submit={async f=>{
     await upload(path,f,w.assignment_id);await api(path+'/assignments/'+w.assignment_id+'/submissions',{body:value(f,'body')});reload();
    }}><label>제출 내용<textarea name="body" required/></label><Attach/></Form>}
  </article>)}</section>;
}
function ChatPanel({path,s,reload}:{path:string;s:Lesson;reload:()=>void}){
 const [note,show]=useState(''),[draft,write]=useState(''),[revision,next]=useState(0);
 const rid=useRef(''),box=useRef<HTMLDivElement>(null),task=useTask();
 const active=s.status==='approved';
 useEffect(()=>{const el=box.current;if(el)el.scrollTop=el.scrollHeight},[s.messages.length]);
 return <section><h2>상담 대화</h2>
  <div className="messages" ref={box} role="log" aria-label="대화 내역">{s.messages.map(m=><p key={m.message_id} className={m.mine?'mine':''}><small>{m.mine?'나':'상대방'} · {koreaTime(m.created_at)}</small>{m.body}</p>)}
  {!s.messages.length&&<p>아직 대화가 없어요. 연락처는 공유하지 마세요.</p>}</div>
  {active&&<Form label="메시지 보내기" submit={async()=>{
   const result=await api<{help:boolean}>(path+'/messages',{body:draft,request_id:rid.current||crypto.randomUUID()});
   write('');rid.current='';if(result.help)show('담당자에게 확인을 요청했어요. 아래에서 지역 상담센터도 확인할 수 있어요.');reload();
  }}><label>메시지<textarea name="message" required value={draft} maxLength={2000} onChange={e=>{write(e.target.value);rid.current=crypto.randomUUID()}}/></label></Form>}
  <div className="choices">{['도움 요청','신고','차단'].map((k,i)=><button key={k} disabled={task.busy} onClick={()=>task.run(async()=>{
   if(i===2){
    if(!confirm('차단하면 수업과 상담에 더 이상 참여할 수 없어요. 차단할까요?'))return;
    await api('blocks',{lesson_id:s.lesson_id});reload();return;
   }
   await api('flags',{lesson_id:s.lesson_id,purpose:i?'safety':'help',reason:k});show('담당자 검토를 요청했어요.');reload();
  })}>{k}</button>)}</div>{task.status}{note&&<p role="status">{note}</p>}
  {note&&<CenterGuide/>}
  <h2>수업 자료</h2>
  {s.files.filter(f=>!f.assignment_id).map(f=><Download key={f.file_id} path={path} file={f}/>)}
  {active&&<Form key={revision} label="자료 보내기" submit={async f=>{await upload(path,f);next(n=>n+1);reload()}}><Attach/></Form>}
  <p>다운로드 주소는 30초 동안 유효해요. 이미 받은 파일은 회수할 수 없어요.</p>
 </section>;
}
function Journal({path,s,mentor,reload}:{path:string;s:Lesson;mentor:boolean;reload:()=>void}){
 const [revision,next]=useState(0);
 const logs=useLoad<{items:Log[]}>(!mentor&&s.status==='approved'?'study_logs':'');
 return <><h2>공유한 학습일지</h2>{logs.status}
 {s.journal.map((v,i)=><p key={i}>{v.day} · {v.minutes}분 · {v.body}</p>)}
 {logs.data&&<Form label="선택한 일지만 멘토에게 공유" submit={async f=>{await api(path+'/journal',{id:value(f,'log')});reload()}}>
  <label>이 수업과 같은 과목의 학습일지<select name="log" required defaultValue=""><option value="">공유할 일지 선택</option>
  {logs.data.items.filter(l=>!l.assessment&&l.subject===s.subject).map(l=><option value={l.study_log_id} key={l.study_log_id}>{l.day} · {l.reflection.slice(0,50)}</option>)}</select></label></Form>}
 {mentor&&<section><h2>내 상담 기록</h2>{s.notes.map((v,i)=><p key={i}>{koreaTime(v.created_at)} · {v.body}</p>)}
  <Form key={revision} label="상담 기록 저장" submit={async f=>{await api(path+'/notes',{body:value(f,'note')});next(n=>n+1);reload()}}>
   <label>담당 멘토 전용 메모<textarea required name="note"/></label></Form></section>}</>;
}
export function useEvents(url:string,reload:()=>void){
 const callback=useRef(reload);
 useEffect(()=>{callback.current=reload},[reload]);
 useEffect(()=>{
  if(!url)return;
  const events=new EventSource('/api/'+url);
  events.onmessage=()=>callback.current();
  return ()=>events.close();
 },[url]);
}
function Session({id,demo,mentor}:{id:string;demo:boolean;mentor:boolean}){
 const path='lessons/'+id;
 const {data:s,status,reload}=useLoad<Lesson>(path,undefined,demo?1900:4500);
 useEvents(demo?'':path+'/events',reload);
 if(!s)return <>{status}<p>입장되지 않으면 수업 승인, 본인인증과 동의 상태를 확인하세요.</p></>;
 return <><h2>{s.subject} · {s.status==='approved'?'승인된 수업':'종료된 수업'}</h2>
 <div className="columns"><div>
 {s.status==='approved'&&s.lesson_type==='online'&&<Room path={path} demo={demo}/>}
 <ChatPanel s={s} path={path} reload={reload}/></div>
 <div><Assignments s={s} path={path} reload={reload} mentor={mentor}/><Journal s={s} path={path} mentor={mentor} reload={reload}/></div></div></>;
}
export function Classroom({page,role,demo}:{page:string;role:Actor['role'];demo:boolean}){
 const id=useSearchParams().get('id'),mentor=role==='mentor';
 const tasks=useLoad<{items:Work[]}>(page==='mentor/tasks'?'assignments':'');
 const pending=tasks.data?.items.filter(w=>w.submission_id&&!w.grade);
 return <>{page==='mentor/tasks'?<>{tasks.status}<h2>평가할 제출물 {pending?.length??0}건</h2>{pending?.map(w=><Row key={w.assignment_id} href={'/mentor/lessons?id='+w.lesson_id}>{w.subject} · {w.title}</Row>)}</>:
 id?<><Session key={id} id={id} demo={demo} mentor={mentor}/><Row href={mentor?'/mentor/lessons':'/lessons'}>수업 내역으로</Row></>:<MatchRows role={role} onlyLessons/>}
 <Row href={mentor?'/mentor':'/home'}>홈으로 돌아가기</Row></>;
}
