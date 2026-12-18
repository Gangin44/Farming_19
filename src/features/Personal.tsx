'use client';
import {useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {api,Form,Field,Row,useTask} from '@/components/ui';
import {useLoad,value} from '@/components/data';
import {koreaTime} from '@/lib/contracts';
import type {Match} from '@/lib/matching';
import {kinds,type CV,type Option,type Activity,type Pref,type Ticket,type Statement,allowedAlert} from '@/lib/social';
import {CenterGuide,Linked} from './Support';
import {Updates} from './Learning';
import type {Dashboard} from '@/server/learning';
import {useEvents} from './Classroom';
export function PaymentHistory({demo}:{demo:boolean}){
 const list=useLoad<{items:Statement[]}>('payment_history');
 return <details><summary>결제 내역 조회</summary><p>{demo?'모의 이력 · ':''}결제가 발생하지 않아요.</p>{list.status}
 {list.data?.items.map(r=><p key={r.payment_id}>{koreaTime(r.created_at)} · {Number(r.amount).toLocaleString('ko-KR')}원</p>)}{list.data&&!list.data.items.length&&<p>결제 내역이 없어요.</p>}</details>;
}
function Settings(){
 const prefs=useLoad<Pref>('settings'),[note,show]=useState(''),[saved,set]=useState(false);
 return <div className="columns"><section><h2>알림 수신 설정</h2>{prefs.status}
 {prefs.data&&<Form label="알림 저장" submit={async f=>{await api('settings',{lessons:f.has('lessons'),community:f.has('community'),support:f.has('support')},'PUT');prefs.reload();show('수신 설정을 저장했어요.')}}>
 {([['lessons','수업·과제'],['community','답변·공감'],['support','찜한 공고 변경']] as const).map(([key,label])=>
  <label className="checkLine" key={key}><input name={key} type="checkbox" defaultChecked={prefs.data![key]}/>{label}</label>)}
 <p>문의 답변과 주요 공지는 계속 표시돼요.</p>
 </Form>}{note&&<p role="status">{note}</p>}</section>
 <section><h2>계정 보안</h2><p>이메일로 가입한 계정에서 비밀번호를 변경할 수 있어요.</p>
 <Form key={String(saved)} label="비밀번호 변경" submit={async f=>{
   await api('auth/change_password',{current_password:f.get('old'),password:f.get('new')});set(true);
 }}><Field label="현재 비밀번호" name="old" type="password" auto="current-password"/><Field label="새 비밀번호 (10자 이상)" name="new" type="password" auto="new-password"/></Form>
 {saved&&<p role="status">비밀번호를 변경했어요.</p>}<Row href="/reset-password">비밀번호 재설정</Row></section></div>;
}
export function Tickets({admin=false}:{admin?:boolean}){
 const list=useLoad<{items:Ticket[]}>(admin?'admin/tickets':'tickets',undefined,15000);
 const [ticket,show]=useState('');
 const staff=useLoad<{items:{user_id:string}[]}>(admin?'admin/staff':'');
 return <section><h2>{admin?'배정된 문의':'내 문의'}</h2>
 {!admin&&<Form key={ticket} label="문의 등록" submit={async f=>{const r=await api('tickets',{body:value(f,'body')});show(r.ticket_id);list.reload()}}>
  <label>문의 내용<textarea name="body" required maxLength={2000}/></label></Form>}
 {ticket&&<p role="status">접수 완료 · {ticket.slice(-8)}</p>}{list.status}
 {list.data?.items.map(t=><article key={t.ticket_id} className="entry"><h3>{t.answer?'답변 완료':'접수'} · {t.ticket_id.slice(-8)}</h3>
  <p>{koreaTime(t.created_at)}</p><p>{t.body}</p>
  {admin&&!t.answer&&<details><summary>담당자 배정</summary>{staff.status}<Form label="배정 저장" submit={async f=>{
    await api('admin/tickets/'+t.ticket_id+'/assign',{staff:value(f,'staff')},'PATCH');list.reload();
   }}><label>담당 운영자<select name="staff">{staff.data?.items.map(s=><option value={s.user_id} key={s.user_id}>{s.user_id.slice(-8)}</option>)}</select></label></Form></details>}
  {t.answer?<p className="lead">답변 · {t.answer}</p>:admin&&<Form label="답변 저장" submit={async f=>{
    await api('admin/tickets/'+t.ticket_id,{answer:value(f,'answer')},'PATCH');list.reload();
  }}><label>답변<textarea name="answer" required/></label></Form>}</article>)}
 {list.data&&!list.data.items.length&&<p>접수된 문의가 없어요.</p>}</section>;
}
function Help(){
 const list=useLoad<{items:string[][]}>('help');
 return <div className="columns"><div><h2>자주 묻는 질문</h2>{list.status}
 {list.data?.items.map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}
 <CenterGuide/></div><Tickets/></div>;
}
function Resumes(){
 const id=useSearchParams().get('id');
 const {data,status,reload}=useLoad<{items:CV[];options:Option[]}>('resumes');
 const detail=useLoad<CV>(id?'resumes/'+id:'');
 const [revision,next]=useState(0);
 if(id)return <>{detail.status}{detail.data&&<div className="document"><small>비공개 이력서 · {koreaTime(detail.data.created_at)}</small>
 <h2>{detail.data.title}</h2>{detail.data.items.map((item,i)=><p className="entry" key={i}>{item}</p>)}</div>}<Row href="/resumes">이력서 목록</Row></>;
 return <div className="columns"><section><h2>내 이력서</h2><p>선택한 활동과 학습 기록만 저장되고 나만 볼 수 있어요.</p>{status}
 {data?.items.map(x=><Row href={'/resumes?id='+x.resume_id} key={x.resume_id}>{x.title} · {koreaTime(x.created_at)}</Row>)}
 {data&&!data.items.length&&<p>저장한 이력서가 없어요.</p>}</section>
 <section><h2>이력서 만들기</h2>{data&&(data.options.length?<Form key={revision} label="비공개로 저장" submit={async f=>{
   if(!f.has('ids'))throw Error('기록을 하나 이상 선택하세요.');
   await api('resumes',{title:value(f,'title'),ids:f.getAll('ids')});next(n=>n+1);reload();
 }}><label>이력서 제목<input name="title" maxLength={100} required/></label>
  {data.options.map(o=><label key={o.id} className="checkLine"><input name="ids" value={o.id} type="checkbox"/>{o.label}</label>)}
 </Form>:<p>아직 선택할 학습 기록이나 완료한 활동이 없어요.</p>)}
 <Row href="/study">학습 기록 남기기</Row><Row href="/roadmap">활동 완료하기</Row></section></div>;
}
function description(a:Activity){
 return koreaTime(a.starts_at)+' · '+(a.lesson_type==='offline'?'대면':'온라인')+' '+a.subject+' · '+a.kind+' '+a.minutes+'분';
}
export function ActivityReview(){
 const {status,data,reload}=useLoad<{items:Activity[]}>('admin/mentor_activities');
 const task=useTask();
 return <section><h2>활동 인증과 인센티브</h2><p>처리 내역만 기록하며 송금하지 않아요.</p>{task.status}{status}
 {data?.items.map(a=><article className="entry" key={a.activity_id}><h3>{description(a)}</h3><p>활동 번호 {a.activity_id.slice(-8)}</p>
 {a.certified_at?<details><summary>인증 완료 · 인센티브 {a.amount==null?'미등록':a.amount+'원'}</summary>
 <Form label="인센티브 기록" submit={async f=>{await api('admin/mentor_activities/'+a.activity_id+'/incentive',{amount:Number(value(f,'amount'))},'PUT');reload()}}>
 <label>금액 (원)<input name="amount" type="number" min="0" required defaultValue={a.amount??''}/></label></Form></details>:
 <button disabled={task.busy} onClick={()=>task.run(async()=>{await api('admin/mentor_activities/'+a.activity_id,{},'PATCH');reload()})}>활동 인증 승인</button>}</article>)}
 {data&&!data.items.length&&<p>제출한 활동이 없어요.</p>}</section>;
}
function Portfolio({demo}:{demo:boolean}){
 const activities=useLoad<{items:Activity[]}>('mentor_activities');
 const matches=useLoad<{items:Match[]}>('matches');
 const incentives=useLoad<{items:Activity[]}>('me/incentives');
 const id=useSearchParams().get('id');
 const doc=useLoad<Activity>(id?'mentor_activities/'+id+'/certificate':'');
 if(id)return <>{doc.status}{doc.data&&<section className="document"><h2>{demo?'모의 ':''}멘토 활동 인증서</h2>
 <p>이어온 운영자 확인 · 기관 발급 실적과 구분해 주세요.</p>
 <p>{description(doc.data)}</p><p>확인일 {koreaTime(doc.data.certified_at!)}</p><p>활동 번호 {doc.data.activity_id}</p>
 <button onClick={()=>window.print()}>인쇄</button></section>}<Row href="/mentor/activities">포트폴리오로 돌아가기</Row></>;
 const available=matches.data?.items.filter(m=>m.status==='completed'&&!activities.data?.items.some(a=>a.lesson_id===m.lesson_id));
 return <div className="columns"><section><h2>완료 수업 보고</h2><p>수업당 한 번만 제출할 수 있어요. 활동 시간은 승인된 수업 일정 기준입니다.</p>
 {matches.status}{activities.status}
 {activities.data&&(available?.length?<Form label="인증 요청" submit={async f=>{await api('mentor_activities',{lesson_id:value(f,'lesson'),kind:value(f,'kind')});activities.reload()}}>
 <label>완료 수업<select name="lesson">{available.map(m=><option key={m.match_id} value={m.lesson_id!}>{m.subject} · {koreaTime(m.starts_at)}</option>)}</select></label>
 <label>활동 구분<select name="kind">{kinds.map(k=><option key={k}>{k}</option>)}</select></label></Form>:<p>보고할 완료 수업이 없어요.</p>)}
 <h2>인센티브 내역</h2>{incentives.status}{incentives.data?.items.map(a=><article className="entry" key={a.activity_id}><h3>{a.subject} · {a.amount?.toLocaleString('ko-KR')}원</h3>
 {a.history.map((h,i)=><p key={i}>{koreaTime(h.created_at)} · {h.previous_amount!=null&&h.previous_amount+'원 → '}{h.amount}원</p>)}</article>)}
 {incentives.data&&!incentives.data.items.length&&<p>처리된 인센티브가 없어요.</p>}</section>
 <section><h2>활동 포트폴리오</h2><p>{demo?'모의 내역 · ':''}확인된 활동 {activities.data?.items.reduce((n,v)=>n+(v.certified_at?v.minutes:0),0)??0}분</p>
 {activities.data?.items.map(a=><article key={a.activity_id} className="entry"><h3>{description(a)}</h3>
 <Row href={'/mentor/lessons?id='+a.lesson_id}>수업 내역 확인</Row>
 {a.certified_at?<Row href={'/mentor/activities?id='+a.activity_id}>인증서 열기</Row>:<p>운영자 확인 대기</p>}</article>)}</section></div>;
}
function Notifications({demo,mentor}:{demo:boolean;mentor:boolean}){
 const notices=useLoad<{items:{body:string;announcement_id:string}[]}>(mentor?'announcements':'');
 const dash=useLoad<Dashboard>(mentor?'':'home',undefined,9000);
 const data=useLoad<{items:{kind:string;source_id:string}[];prefs:Pref}>('alerts',undefined,9000);
 useEvents(demo?'':'events',()=>{dash.reload();data.reload()});
 return <>{notices.status}{notices.data?.items.map(x=><p className="entry" key={x.announcement_id}>{x.body}</p>)}{dash.status}{data.status}{dash.data&&<Updates s={dash.data}/>}
 {mentor&&data.data?.items.filter(n=>allowedAlert(data.data!.prefs,n.kind)).map((n,i)=><Row key={i} href={n.kind==='ticket'?'/help':n.kind==='incentive'||n.kind==='certificate'?'/mentor/activities':['comment','reaction'].includes(n.kind)?'/community?id='+n.source_id:['message','submission'].includes(n.kind)?'/mentor/lessons?id='+n.source_id:'/mentor/requests'}>
 {({submission:'과제 제출',message:'상담 메시지',ticket:'문의 답변',incentive:'인센티브 변경',certificate:'활동 인증',comment:'새 답변',reaction:'공감'} as Record<string,string>)[n.kind]??'신청 상태 변경'}</Row>)}
 {data.data?.prefs.support&&!mentor&&<Linked page="notifications"/>}<Row href="/settings">알림 수신 설정</Row></>;
}
export function Personal({page,mentor,demo}:{page:string;mentor:boolean;demo:boolean}){
 return <>{page==='settings'?<Settings/>:page==='help'?<Help/>:page==='resumes'?<Resumes/>:page==='notifications'?<Notifications mentor={mentor} demo={demo}/>:<Portfolio demo={demo}/>}
 <Row href={mentor?'/mentor':'/home'}>홈으로 돌아가기</Row></>;
}
