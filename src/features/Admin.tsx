'use client';
import {useState} from 'react';
import {Form,api,useTask} from '@/components/ui';
import {useLoad,value} from '@/components/data';
import {koreaTime} from '@/lib/contracts';
import {koreaDay} from '@/lib/support';
import type {Flag} from '@/lib/classroom';
import {statuses} from '@/lib/matching';
import {sources,type Counts,type Member,type Monitoring,type Announcement,type ImportData,type Issue,type DatasetStat,type Policy} from '@/lib/operations';
import {MatchRows,MentorChecks} from './Matching';
import {ActivityReview,Tickets} from './Personal';
import {CenterGuide} from './Support';
function Dashboard(){
 const [query,filter]=useState('');
 const {data,status,reload}=useLoad<{start:string;end:string;counts:Counts|null}>('admin/dashboard'+query);
 const task=useTask();
 const counts=data?.counts;
 return <><div className="sectionHead"><h2>이용과 매칭</h2><button className="textAction" onClick={reload}>새로고침</button></div>
 <div className="statFilter"><Form label="통계 조회" submit={async f=>{const q=new URLSearchParams();for(const k of ['start','end','region'])q.set(k,value(f,k));filter('?'+q)}}>
  <div className="pair"><label>신청 시작일<input type="date" name="start" defaultValue={data?.start}/></label>
  <label>신청 종료일<input type="date" name="end" defaultValue={data?.end}/></label></div>
  <label>지역 (빈칸은 전국)<input name="region"/></label></Form></div>{status}
 {data&&<p>{data.start} ~ {data.end} · 한국 시간 · 한 신청의 승인 이력은 한 번만 세요.</p>}
 {counts?<dl className="metrics">{([['신청 학생',counts.users,'명'],['수업 신청',counts.requested,'건'],['누적 승인',counts.approved,'건'],['진행 중',counts.active,'건'],['완료',counts.completed,'건'],['취소',counts.cancelled,'건'],['활동 인증',counts.minutes,'분']] as const).map(([k,v,u])=><div key={k}><dt>{k}</dt><dd>{v.toLocaleString('ko-KR')}<small>{u}</small></dd></div>)}</dl>:data&&<p>참여자가 10명 미만인 지역은 표시하지 않아요.</p>}
 <p>활동 시간은 승인된 수업 일정 중 운영자가 활동 인증을 마친 분량입니다.</p>
 <button className="textAction" onClick={()=>task.run(async()=>{await api('admin/dashboard'+query);window.print()})}>통계 인쇄</button>{task.status}
 <PolicyReport/></>;
}
function PolicyReport(){
 const [period,choose]=useState(()=>koreaDay(new Date()).slice(0,7));
 const url='admin/policy_reports?period='+period;
 const {status,data}=useLoad<{items:Policy[];demo:boolean}>(period?url:'');
 const task=useTask();
 return <section className="policy"><h2>지역별 수요와 공급</h2>
  <label>신청 기준월<input type="month" value={period} onChange={e=>choose(e.target.value)}/></label>{status}
  <p>월별 참여 학생이 10명 이상인 지역만 표시합니다. 다음 달 수요는 이번 달 신청 수에 전월 대비 증감을 더하고, 음수면 0건으로 보정합니다.</p>
  {data&&!data.items.length&&<p>공개할 수 있는 지역 집계가 없어요. 예측을 보류합니다.</p>}
  {data?.items.map(r=><article key={r.region} className="entry"><h3>{r.region} · 학생 {r.people}명</h3>
   <p>신청 · 전월 {r.previous==null?'미확인':r.previous+'건'} → 이번 달 {r.current}건</p>
   <p>{r.next} 예상 {r.estimate==null?'보류':r.estimate+'건'} · 공급 {r.capacity==null?'미확인':r.capacity+'건'}</p>
   <strong>{r.shortage==null?'부족 여부 판단 보류':r.shortage?'공급 '+r.shortage+'건 부족':'예상 수요 충족'}</strong>
   {r.resources.map((s,i)=><p key={i}>{s.title} · {s.value}{s.unit} · {s.period} 기준 · 수집 {s.collected_on}</p>)}
  </article>)}
  <p>시설·종사자 수는 참고 지표입니다. 같은 지역의 다음 달 수업 처리 가능 건수가 한 자료로 확인될 때만 비교합니다.</p>
  <button disabled={!data?.items.length||task.busy} onClick={()=>task.run(async()=>{
    const r=await api(url,{});const response=await fetch('/api/admin/policy_reports/'+r.policy_report_id+'/download');
    if(!response.ok)throw Error('집계 파일을 다시 요청해 주세요.');
    const a=document.createElement('a');a.href=URL.createObjectURL(await response.blob());a.download=(data?.demo?'가상-':'')+'지역정책-'+period+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  })}>지역 통계와 정책 리포트 CSV 저장</button>{task.status}</section>;
}
function Members(){
 const {data,status,reload}=useLoad<{items:Member[]}>('admin/members'),task=useTask();
 const [search,filter]=useState(''),[revision,next]=useState(0);
 return <><div className="shortcuts"><a href="#verify">멘토 자격과 후기</a><a href="#certify">활동 승인</a></div><section><h2>회원 상태</h2><p>운영 확인은 수업 입장 권한을 부여하지 않습니다. 참여 제한은 매칭과 수업 접근에 적용됩니다.</p>
 <label>역할 또는 회원 번호 검색<input type="search" onChange={e=>filter(e.target.value.trim())}/></label>{status}{task.status}
 {data?.items.filter(u=>(u.user_id+(u.role==='student'?'학생':'멘토')).includes(search)).map(u=><details className="entry" key={u.user_id}>
  <summary>{u.role==='student'?'학생':'멘토'} {u.user_id.slice(-8)} · {u.verified?'본인인증 확인':'인증 미확인'} · {u.limited?'제한 중':'제한 없음'}</summary>
  <p>운영 확인 {u.reviewed?'완료':'대기'} {u.verification_status&&' · 자격 '+({verified:'검증',pending:'대기',rejected:'반려'} as Record<string,string>)[u.verification_status]}</p>
  <div className="choices">{[...u.reviewed?[]:['check'],u.limited?'release':'limit',...u.role==='mentor'&&u.verification_status!=='pending'?['recheck']:[]].map(action=>
    <button key={action} disabled={task.busy} onClick={()=>task.run(async()=>{
      await api('admin/members/'+u.user_id,{action},'PATCH');reload();next(v=>v+1);
    })}>{({check:'확인 기록',release:'참여 제한 해제',limit:'참여 제한',recheck:'자격 재심사'} as Record<string,string>)[action]}</button>)}</div>
 </details>)}</section><div id="verify"><MentorChecks key={revision} onChange={reload}/></div><div id="certify"><ActivityReview/></div></>;
}
function CaseReview({f,reload}:{f:Flag;reload:()=>void}){
 const path='admin/flags/'+f.flag_id;
 const [records,display]=useState<{body:string;created_at:string}[]>();
 const job=useTask();
 const centers=useLoad<{items:{id:string;title:string}[]}>(f.lesson_id&&f.status==='open'?'resources?kind=기관&dataset_id=15109781':'');
 return <article className="entry"><h3>{f.purpose==='help'?'도움 요청':f.lesson_id?'수업 신고':f.comment_id?'댓글 신고':'게시글 신고'} · {koreaTime(f.created_at)}</h3>
 <p>{f.reason} · {({open:'검토 대기',resolved:'처리 완료',hide:'숨김',restore:'복구',resolve:'처리 완료'} as Record<string,string>)[f.status]}</p>
 {f.reported&&<p>{f.reported}</p>}
 {f.lesson_id?f.status==='open'?<>
  <details onToggle={e=>{if(!e.currentTarget.open)display(undefined)}}><summary>배정된 상담 범위 열람</summary>
  <Form label="열람 기록 후 확인" submit={async form=>{const data=await api<{items:{body:string;created_at:string}[]}>(path+'/review',{reason_code:value(form,'reason_code')});display(data.items)}}>
   <label>열람 사유<select name="reason_code" defaultValue="" required><option value="">선택</option><option value="safety">안전 신고 조사</option><option value="help">도움 요청 검토</option></select></label></Form>
   {records?.map((v,i)=><p key={i}>{koreaTime(v.created_at)} · {v.body}</p>)}{records&&!records.length&&<p>해당 범위에 대화가 없어요.</p>}</details>
  <details><summary>처리 결과 기록</summary>{centers.status}
  <Form label="처리 완료" submit={async form=>{
   const v=value(form,'resolution');
   await api(path+'/decision',{resolution:v==='student'||v==='mentor'?'참여 제한':v,restrict:['student','mentor'].includes(v)?v:undefined,center_id:value(form,'center')||undefined},'PATCH');
   display(undefined);reload();
  }}><label>조치<select name="resolution"><option>검토 완료</option><option>연계 안내</option><option value="student">학생 참여 제한</option><option value="mentor">멘토 참여 제한</option></select></label>
   <label>연계 기관<select name="center"><option value="">미지정</option>{centers.data?.items.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label></Form></details>
 </>:<p>{f.resolution} · {f.restriction==='mentor'?'멘토':f.restriction==='student'?'학생':''} {f.center_id&&'기관 연계 기록'}</p>:
 <div className="choices">{[f.status==='hide'?'restore':'hide','resolve'].map(action=><button key={action} disabled={job.busy} onClick={()=>job.run(async()=>{
  await api(path,{action},'PATCH');reload();
 })}>{action==='restore'?'복구':action==='hide'?'숨김':'검토 완료'}</button>)}</div>}{job.status}</article>;
}
function Supervision(){
 const monitor=useLoad<{items:Monitoring[]}>('admin/monitor',undefined,10000);
 const flags=useLoad<{items:Flag[]}>('admin/flags',undefined,10000);
 const refresh=()=>{flags.reload();monitor.reload()};
 return <><div className="shortcuts"><a href="#cases">신고와 도움 요청</a><a href="#monitor">상담 현황</a></div><div className="columns"><div><MatchRows role="admin"/><section><h2 id="monitor">상담 진행 현황</h2>{monitor.status}
 {monitor.data?.items.map(m=><div className="entry" key={m.lesson_id}><strong>{m.subject} · {statuses[m.status]} · 접수 {m.flags}건</strong>
 <p>첫 입장 {m.started?koreaTime(m.started):'기록 없음'}</p><p>퇴장·종료 {m.ended?koreaTime(m.ended):'기록 없음'}</p></div>)}</section></div>
 <aside id="cases"><h2>신고와 도움 요청</h2>{flags.status}{flags.data?.items.map(f=><CaseReview f={f} key={f.flag_id} reload={refresh}/>)}
 {flags.data&&!flags.data.items.length&&<p>배정된 요청이 없어요.</p>}<CenterGuide/></aside></div></>;
}
function Imports({demo}:{demo:boolean}){
 const data=useLoad<ImportData&{stats:DatasetStat[],published?:boolean}>('admin/imports');
 const errors=useLoad<{items:Issue[]}>('admin/data_error_reports');
 const [note,show]=useState('');
 return <><div className="columns"><section><h2>출처와 수집 결과</h2>{data.status}
  {data.data?.sources.map((r,i)=><article className="entry" key={i}><h3>{r.provider} · {r.records}건</h3><p>{r.dataset_id} · {r.mode==='demo'?'가상 자료':r.mode==='file'?'공개 파일':'API 사전 적재'} · {koreaTime(r.collected)}</p></article>)}
  <h2>자료원별 수집 이력</h2>{data.data?.stats.map(s=><div className="entry" key={s.dataset_id}><strong>{s.dataset_id}</strong>
   <p>성공 {s.success}회 · 실패 {s.failed}회 · 마지막 정상본 {s.lastGood?koreaTime(s.lastGood):'없음'}</p>
   {s.state==='failed'&&<p className="error">최근 수집 실패 · 이전 정상본 유지</p>}</div>)}
  {data.data?.jobs?.map((j,i)=><p key={i}>{j.dataset_id} · {j.status==='queued'?'대기':'수집 중'}</p>)}
  {data.data&&<Form label={data.data.published?'공개 파일 다시 확인':demo?'합성 자료 다시 적재':'재수집 요청'} submit={async f=>{
    try{await api('admin/imports',{dataset:value(f,'dataset')});show(data.data?.published?'공개 파일 확인 완료':demo?'합성 자료 적재 완료':'수집 작업을 요청했어요.')}finally{data.reload()}
  }}><label>자료원<select name="dataset">{data.data.published?<option value="public">로컬 공개 자료</option>:(demo?sources.slice(0,4):sources).map(k=><option key={k}>{k}</option>)}</select></label></Form>}{note&&<p role="status">{note}</p>}
 </section><section><h2>자료 오류 신고</h2>{errors.status}
  {errors.data?.items.map(r=><article className="entry" key={r.report_id}><h3>{r.title||r.target_id.slice(-8)}</h3><p>{r.reason}</p>
   {!demo&&r.url?.startsWith('https://')&&<a href={r.url} rel="noreferrer" target="_blank">원문 대조</a>}
   {r.resolution&&<p>최근 처리 · {r.resolution}</p>}
   <details><summary>원문 대조 결과 기록</summary><p>원자료는 검증한 정정본을 수집해야 바뀝니다.</p><Form label="검토 저장" submit={async f=>{
    await api('admin/data_error_reports/'+r.report_id,{resolution:value(f,'resolution'),status:value(f,'status')},'PATCH');errors.reload();
   }}><label>상태<select name="status"><option value="confirmed">오류 확인</option><option value="corrected">정정본 대조 완료</option><option value="dismissed">이상 없음</option></select></label>
   <label>확인한 원문과 결과<textarea required name="resolution"/></label></Form></details></article>)}
  {errors.data&&!errors.data.items.length&&<p>접수된 오류가 없어요.</p>}
 </section></div><PolicyReport/></>;
}
function NoticeEditor({item,reload}:{item?:Announcement;reload:()=>void}){
 const [revision,next]=useState(0);
 return <Form key={revision} label={item?'변경 저장':'공지 등록'} submit={async f=>{
   await api('admin/announcements'+(item?'/'+item.announcement_id:''),{audience:value(f,'audience'),visible:f.has('visible'),body:value(f,'body')},item?'PATCH':'POST');
   if(!item)next(n=>n+1);reload();
 }}><label>공지 내용<textarea name="body" required defaultValue={item?.body}/></label>
 <label>대상<select name="audience" defaultValue={item?.audience}><option value="all">전체</option><option value="student">학생</option><option value="mentor">멘토</option></select></label>
 <label className="checkLine"><input type="checkbox" name="visible" defaultChecked={item?.visible}/>공개</label></Form>;
}
function Notices(){
 const {data,status,reload}=useLoad<{items:Announcement[]}>('admin/announcements');
 return <div className="columns"><section><h2>공지 작성</h2><NoticeEditor reload={reload}/>{status}<h2>공지 목록</h2>
 {data?.items.map(x=><details key={x.announcement_id}><summary>{x.visible?'공개':'비공개'} · {x.body.slice(0,40)}</summary>
 <NoticeEditor item={x} reload={reload}/></details>)}</section><Tickets admin/></div>;
}
export function Admin({page,demo}:{page:string;demo:boolean}){
 if(page==='admin/matches')return <Supervision/>;
 if(page==='admin/members')return <Members/>;
 if(page==='admin/imports')return <Imports demo={demo}/>;
 if(page==='admin/notices')return <Notices/>;
 return <Dashboard/>;
}
