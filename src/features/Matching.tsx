'use client';
import {useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {api,Form,Row,useTask} from '@/components/ui';
import {useLoad,value} from '@/components/data';
import {koreaTime,type Actor} from '@/lib/contracts';
import {statuses,type Match,type Candidate} from '@/lib/matching';
type Reviews={items:{review_id?:string;rating:number;comment:string}[]};
function MentorCard({c,filter,reload}:{c:Candidate;filter:URLSearchParams;reload:()=>void}){
 const [open,toggle]=useState(false);
 const reviews=useLoad<Reviews>(open?'mentors/'+c.mentor_id+'/reviews':'');
 const p=c.profile;
 return <details className="entry" open={open} onToggle={e=>toggle(e.currentTarget.open)}>
  <summary>{p.major} · {p.subjects} · {c.rating?Number(c.rating).toFixed(1)+'점':'후기 없음'}</summary>
  <p>{c.reason}</p><p>{p.intro}</p><p>지도 경험 · {p.experience}</p>
  <p>{p.style} · {p.slots.map(s=>s.day+' '+s.start+'~'+s.end).join(', ')} (한국 시간)</p>
  {reviews.status}{reviews.data?.items.map((r,i)=><p key={i}>{r.rating}점 · {r.comment}</p>)}
  <Form label="수업 신청" submit={async f=>{
    const date=value(f,'day');
    const time=(name:string)=>new Date(date+'T'+value(f,name)+':00+09:00').toISOString();
    await api('matches',{mentor_id:c.mentor_id,subject:value(f,'subject'),request:value(f,'request'),lesson_type:value(f,'lesson_type'),starts_at:time('start'),ends_at:time('end')});
    reload();toggle(false);
  }}>
    <div className="pair"><label>지도 과목<select name="subject" defaultValue={filter.get('subject')??''}>{p.subjects.split(',').map(s=><option key={s}>{s.trim()}</option>)}</select></label>
    <label>수업 방식<select name="lesson_type" defaultValue={filter.get('lesson_type')??undefined}>{p.style.includes('온라인')&&<option value="online">온라인</option>}{p.style.includes('대면')&&<option value="offline">대면</option>}</select></label></div>
    <label>학습 내용<textarea name="request" required maxLength={500}/></label>
    <label>수업 날짜<input type="date" name="day" required defaultValue={filter.get('dayValue')??''}/></label>
    <div className="pair"><label>시작<input type="time" name="start" defaultValue={filter.get('from')??''} required/></label>
    <label>종료<input type="time" name="end" defaultValue={filter.get('until')??''} required/></label></div>
  </Form>
 </details>;
}
function Directory({reload}:{reload:()=>void}){
 const search=useSearchParams();
 const [filter,set]=useState(()=>new URLSearchParams(search));
 const id=filter.get('id');
 const list=useLoad<{items:Candidate[];questions:string[]}>('mentors'+(id?'/'+id:'')+'?'+filter.toString());
 return <section><h2>배울 과목과 시간</h2>
  <Form label="멘토 찾기" submit={async f=>{
    const params=new URLSearchParams();
    for(const k of ['major','subject','lesson_type','dayValue','from','until'])if(value(f,k))params.set(k,value(f,k));
    const day=value(f,'dayValue');
    if(day&&value(f,'from')&&value(f,'until')){
      for(const [k,n] of [['starts_at','from'],['ends_at','until']])params.set(k,new Date(day+'T'+value(f,n)+':00+09:00').toISOString());
    }
    set(params);
  }}>
    <div className="pair"><label>과목<input name="subject" defaultValue={filter.get('subject')??''}/></label><label>전공<input name="major"/></label>
    <label>방식<select name="lesson_type"><option value="">모두</option><option value="online">온라인</option><option value="offline">대면</option></select></label>
    <label>날짜<input type="date" name="dayValue"/></label><label>시작 시각<input type="time" name="from"/></label><label>종료 시각<input type="time" name="until"/></label></div>
  </Form>
  {list.status}{list.data?.questions.map(q=><p key={q}>{q}</p>)}
  <h2>검증된 멘토 {list.data?.items.length??0}명</h2>
  {list.data?.items.map(c=><MentorCard key={c.mentor_id+filter.toString()} c={c} filter={filter} reload={reload}/>)}
  {list.data&&!list.data.items.length&&<p>조건을 바꿔 다시 찾아보세요.</p>}
 </section>;
}
const actions:Record<string,string>={accept:'수락',approve:'승인',reject:'거절',cancel:'취소',complete:'수업 완료'};
export function MatchRows({role,onlyLessons=false}:{role:Actor['role'];onlyLessons?:boolean}){
 const {data,status,reload}=useLoad<{items:Match[]}>('matches');
 const job=useTask();
 const [note,set]=useState('');
 const changed=(s:string)=>{reload();set(s)};
 const items=data?.items.filter(m=>!onlyLessons||['approved','completed'].includes(m.status));
 const priority=(m:Match)=>m.status===(role==='admin'?'accepted':role==='mentor'?'requested':'approved')?0:['requested','accepted','approved'].includes(m.status)?1:2;
 items?.sort((a,b)=>priority(a)-priority(b));
 const rows=<section><div className="sectionHead"><h2>{onlyLessons?'수업 내역':role==='mentor'?'받은 신청 '+(items?.length??0)+'건':'신청 내역'}</h2><button className="textAction" onClick={reload}>새로고침</button></div>
  {status}{job.status}{note&&<p role="status">{note}</p>}
  {items?.map(m=>{
   const approved=m.status==='approved',completed=m.status==='completed';
   const ops:string[]=[];
   if(role==='mentor'&&m.status==='requested')ops.push('accept','reject');
   if(role==='admin'&&m.status==='accepted')ops.push('approve','reject');
   if(role==='mentor'&&approved)ops.push('complete');
   if(!completed&&['requested','accepted','approved'].includes(m.status))ops.push('cancel');
   return <article className="entry" key={m.match_id}>
    <p>{statuses[m.status]} · 신청 {m.match_id.slice(-8)} · {m.lesson_type==='offline'?'대면':'온라인'}</p>
    <h3>{m.title||m.subject}</h3><p>{koreaTime(m.starts_at)} ~ {koreaTime(m.ends_at)}</p>
    {m.request&&<p>{m.request}</p>}{m.completed_at&&<p>완료 · {koreaTime(m.completed_at)}</p>}
    <div className="choices">{ops.map(op=><button key={op} className={op==='accept'||op==='approve'?'primary':undefined} disabled={job.busy} onClick={()=>job.run(async()=>{
      try{await api('matches/'+m.match_id+'/'+op,{});changed(actions[op]+' 처리를 마쳤어요.')}finally{reload()}
    })}>{actions[op]}</button>)}</div>
    {approved&&role==='mentor'&&<details><summary>수업 개설과 수정</summary><Form label="수업 저장" submit={async f=>{
      await api('lessons/'+m.lesson_id,{title:value(f,'title')},'PATCH');changed('수업을 저장했어요.');
    }}><label>수업 제목<input name="title" required defaultValue={m.title??m.subject}/></label></Form></details>}
    {(approved||completed)&&role!=='admin'&&<Row href={(role==='student'?'/lessons':'/mentor/lessons')+'?id='+m.lesson_id}>{approved?'수업 열기':'과제와 피드백'}</Row>}
    {completed&&role==='student'&&!m.reviewed&&<details><summary>후기 작성</summary><Form label="후기 등록" submit={async f=>{
      await api('lessons/'+m.lesson_id+'/reviews',{rating:Number(value(f,'rating')),comment:value(f,'comment')});changed('검토 후 공개돼요.');
    }}><label>평점<select name="rating">{[5,4,3,2,1].map(n=><option key={n}>{n}</option>)}</select></label><label>후기<textarea name="comment" maxLength={500} required/></label></Form></details>}
   </article>;
  })}{items?.length===0&&<p>아직 연결된 목록이 없어요.</p>}</section>;
 return role==='student'&&!onlyLessons?<><div className="columns"><Directory reload={()=>changed('신청을 보냈어요.')}/>{rows}</div><Row href="/home">홈으로 돌아가기</Row></>:rows;
}
export function MentorChecks({onChange}:{onChange:()=>void}){
 const mentors=useLoad<{items:Candidate[]}>('admin/mentors'),reviews=useLoad<Reviews>('admin/reviews'),task=useTask();
 return <div className="columns"><section><h2>멘토 자격 검토</h2>{mentors.status}{task.status}
  {mentors.data?.items.map(c=><article className="entry" key={c.mentor_id}><h3>{c.profile.major} · {c.profile.subjects}</h3>
    <p>{c.profile.experience}</p><p>{c.profile.intro}</p><div className="choices">
    {['verified','rejected'].map(d=><button key={d} disabled={task.busy} onClick={()=>task.run(async()=>{await api('admin/mentors/'+c.mentor_id,{decision:d},'PATCH');mentors.reload();onChange()})}>{d==='verified'?'자격 승인':'반려'}</button>)}</div></article>)}
  {!mentors.data?.items.length&&<p>검토할 멘토가 없어요.</p>}</section>
  <section><h2>후기 공개 검토</h2>{reviews.status}{reviews.data?.items.map(r=><article className="entry" key={r.review_id}><p>{r.comment}</p><Form label="검토 후 공개" submit={async f=>{
   await api('admin/reviews/'+r.review_id,{comment:value(f,'comment')},'PATCH');reviews.reload();
  }}><label>개인정보를 제거한 공개 문구<textarea required name="comment" maxLength={150}/></label></Form></article>)}
  {!reviews.data?.items.length&&<p>검토할 후기가 없어요.</p>}</section></div>;
}
