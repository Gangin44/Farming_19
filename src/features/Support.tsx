'use client';
import Link from 'next/link';
import {useEffect,useState} from 'react';
import {useRouter,useSearchParams} from 'next/navigation';
import {Bookmark,BookOpen,CalendarDays,ChevronLeft,ExternalLink,GraduationCap,HeartHandshake,MapPin,Search,Users} from 'lucide-react';
import {api,Empty,Form,Row,useTask} from '@/components/ui';
import {categories,deadline,koreaDay,steps,type Card,type Results,type Task,type Alert} from '@/lib/support';
import {koreaTime} from '@/lib/contracts';

function useData<T>(path:string){
  const [data,setData]=useState<T>(),[error,setError]=useState(false),[version,setVersion]=useState(0);
  useEffect(()=>{
    let active=true;
    api<T>(path).then(next=>{if(active)setData(next)}).catch(()=>{if(active)setError(true)});
    return ()=>{active=false};
  },[path,version]);
  const status=error?<div role="alert"><p>연결을 확인해 주세요.</p><button onClick={()=>{setError(false);setVersion(v=>v+1)}}>다시 시도</button></div>:!data?<p role="status">목록을 불러오고 있어요…</p>:null;
  return {data,status};
}
function fundingLabel(item:Card){
  if(item.referenceOnly)return '미심사 참고 자료 · 확인 필요';
  if(item.archived)return '현재 목록에서 제외됨';
  const group=item.dataset_id==='15028252'?'대학 학자금':item.dataset_id==='15116988'?'고교 학자금':item.category;
  const status=item.review&&item.status==='추가 확인'?'자격 확인 필요':item.status;
  return (item.review?'':'검증 완료 · ')+group+' · '+status;
}
function readable(value?:string){
  return value?.replace(/^[○ㅇ●•]\s*/,'').replace(/\s*[○●•]\s*/g,'\n').trim();
}
const gradeName=(n:number)=>n<=6?'초'+n:n<=9?'중'+(n-6):'고'+(n-9);
function Save({item}:{item:Card}){
  const [saved,setSaved]=useState(item.saved);
  const task=useTask();
  return <div><button className="mark" disabled={task.busy} aria-label={`${item.title} ${saved?'찜 해제':'찜하기'}`} aria-pressed={saved} onClick={()=>task.run(async()=>{
    const result=await api<{saved:boolean}>('bookmarks/'+item.opportunity_id,{},saved?'DELETE':'PUT');setSaved(result.saved);
  })}><Bookmark aria-hidden fill={saved?'currentColor':'none'}/></button>{task.status}</div>;
}
function Listings({query}:{query:string}){
  const router=useRouter(),params=new URLSearchParams(query);
  const {data,status}=useData<Results>('opportunities?'+query);
  const change=(key:string,value:string)=>{
    const p=new URLSearchParams(query);p.delete('cursor');if(value)p.set(key,value);else p.delete(key);
    return '/support?'+p;
  };
  const current=params.get('category')??'';
  return <>
    <form className="searchbox" onSubmit={e=>{
      e.preventDefault();const p=new URLSearchParams(query);p.delete('cursor');
      for(const [key,value] of new FormData(e.currentTarget)){const text=String(value).trim();if(text)p.set(key,text);else p.delete(key)}
      router.push('/support?'+p);
    }}>
      <label>공고 검색<input name="q" placeholder="공고명, 기관명 또는 지원 내용" maxLength={100} defaultValue={params.get('q')??''}/></label>
      <details><summary>학년·지역 조건</summary><div className="conditions"><label>학년<select name="grade" defaultValue={params.get('grade')??''}><option value="">내 정보</option>{Array.from({length:12},(_,i)=><option key={i} value={i+1}>{i<6?'초'+(i+1):i<9?'중'+(i-5):'고'+(i-8)}</option>)}</select></label>
        <label>지역<input name="region" maxLength={80} placeholder="내 정보" defaultValue={params.get('region')??''}/></label></div></details>
      <button className="primary"><Search aria-hidden size={20}/>검색</button>
    </form>
    <nav aria-label="지원 분류" className="filters">{['',...categories].map(c=><Link key={c} href={change('category',c)} aria-current={c===current?'true':undefined}>{c||'전체'}</Link>)}</nav>
    <div className="filters kinds">{[['saved','찜한 공고'],['candidate','신청 후보'],...(data?.published?[['current','모집 기간 내']]:[])].map(([key,label])=><Link key={key} aria-current={params.has(key)?'true':undefined} href={change(key,params.has(key)?'':'1')}>{label}</Link>)}</div>
    {data?.references!==undefined&&<p className="referenceTip">검증 완료 공고 {data.verified}건 · 미심사 참고 자료 {data.references}건<br/>참고 자료는 학년·지역과 관계없이 표시되며 신청 후보에 포함되지 않아요.</p>}
    {(data?.published||data?.references!==undefined)&&<>
      <div className="filters fundingScope" aria-label="자료 대상">
        {[['','전체 대상'],['school','초·중·고'],['college','대학 진학 후']].map(([id,label])=>
          <Link key={id} href={change('scope',id)} aria-current={(params.get('scope')??'')===id?'true':undefined}>{label}</Link>)}
      </div>
      {data.published&&current&&current!=='장학'&&current!=='교육비'&&<p className="referenceTip">연관된 학자금 포함</p>}
      {params.has('candidate')&&<p className="referenceTip">자격과 접수처가 확인된 항목을 표시해요.</p>}
    </>}
    {status}{data&&<><p className="resultCount">{data.total.toLocaleString('ko-KR')}건{data.published?' · 모집 기간 내 '+data.within_dates?.toLocaleString('ko-KR')+'건':' · '+(data.region||'지역 미확인')+' · '+(data.grade?gradeName(data.grade):'학년 미확인')}</p>
      {!data.total&&<Empty title="조건에 맞는 공고가 없어요." href="/support" label="조건 초기화"/>}
      {data.items.map(item=>{
        const Icon=item.category==='장학'?GraduationCap:item.category==='복지'?HeartHandshake:item.category==='멘토링'?Users:BookOpen;
        return <article className={data.published?"notice fileNotice":"notice"} key={item.opportunity_id}>
          <Link href={`/support/${item.opportunity_id}?${query}`} prefetch={false}>{!data.published&&<span className="symbol"><Icon aria-hidden/></span>}
            <span><small>{data.published||item.source_mode!=='demo'?fundingLabel(item):item.category+' · '+item.status}</small><strong>{item.title}</strong>
            {item.referenceOnly?<><span>{item.metadata?.agency}</span><span>{item.provider} · 기준일 {item.source_updated_on}</span><span>현재 모집 여부·신청 자격 미확인</span></>:<>
            <span>{item.continuous?'상시':`마감 ${deadline(item.ends_on)}`}</span>{data.published?<><span>{item.metadata?.agency||item.provider}</span><span className="briefBenefit">{readable(item.benefit)||'혜택 확인 필요'}</span></>:<><span>{item.eligibility||'지원 조건 미확인'}</span><span>{item.provider} · {item.source_updated_on}</span></>}</>}</span>
          </Link>{!item.referenceOnly&&<Save item={item}/>}
        </article>;
      })}
      {params.has('cursor')&&<Row href={change('cursor',String(Math.max(0,Number(params.get('cursor'))-30)))}>이전 목록</Row>}
      {data.next_cursor&&<Row href={change('cursor',data.next_cursor)}>다음 목록</Row>}
    </>}
    <Row href="/home">홈으로 돌아가기</Row>
  </>;
}
function Official({url,label,demo}:{url:string,label:string,demo:boolean}){
  if(!url||demo||!URL.canParse(url)||!url.startsWith('https://')||new URL(url).hostname.endsWith('.invalid'))return <p>{label} · {demo?'가상 링크 비활성':'미확인'}</p>;
  return <a href={url} target="_blank" rel="noreferrer noopener">{label} <ExternalLink size={18} aria-hidden/></a>;
}
function Detail({id,query}:{id:string,query:string}){
  const {data:o,status}=useData<Card>('opportunities/'+id+'?'+query);
  const [added,setAdded]=useState(false),[sent,setSent]=useState(false);
  return <><Link href={'/support?'+query}><ChevronLeft aria-hidden/>검색 목록</Link>{status}{o&&<>
    <div className="notice"><h2>{o.title}</h2>{!o.referenceOnly&&(!o.archived||o.saved)&&<Save item={o}/>}</div>
    {o.referenceOnly&&<p>{o.provider} · 기준일 {o.source_updated_on} · 아래 자격과 기간은 당시 자료이며 현재 모집 여부와 신청 자격은 확인이 필요합니다.</p>}
    <p className={o.candidate?'success':'badge'}>{o.source_mode==='demo'?o.category+' · '+o.status:fundingLabel(o)}</p>
    {o.metadata?.agency&&<p className="agencyName">{o.metadata.agency}</p>}
    {o.review&&<p className="libraryNote">{o.archived?'현재 공개 목록에서 제외된 자료입니다.':'장학재단에 등록된 모집 이력입니다. 접수 여부는 운영기관에서 확인하세요.'}</p>}
    {!!o.metadata?.topics?.length&&<p>관련 활동 · {o.metadata.topics.join(' · ')}</p>}
    <dl className="details">{Object.entries({...(o.metadata?.school_type?{'학교 구분':o.metadata.school_type.replaceAll('고','고 ').replaceAll('계열','계열 ')}:{}),'대상 지역':o.region||(o.metadata?.school_type?'자격의 거주 조건 참고':''),'학년':o.grade_min&&o.grade_max?(o.grade_min===o.grade_max?gradeName(+o.grade_min):`${gradeName(+o.grade_min)}~${gradeName(+o.grade_max)}`):o.metadata?.grade?.replaceAll('학기','학기 '),'자격':readable(o.metadata?.eligibility||o.eligibility),'혜택':readable(o.benefit),'접수 기간':o.continuous?'상시':deadline(o.starts_on)+' ~ '+deadline(o.ends_on),'기관 문의':o.contact}).map(([label,value])=><div key={label}><dt>{label}</dt><dd className="detailLines">{value||'미확인'}</dd></div>)}</dl>
    {!!o.questions.length&&<section className="tint"><h2>신청 전 확인 사항</h2>{o.questions.map(q=><p key={q}>{q}</p>)}</section>}
    <section><h2>원문과 접수처</h2>{o.sources.map(s=><div className="entry" key={s.dataset_id+s.provider+s.external_id}>
      <strong>{s.provider} · {o.metadata?.school_type?'공공데이터 '+s.dataset_id:s.external_id}</strong><p>기준 {s.source_updated_on} · 수집 {s.collected_on} · {s.version}<br/>{s.terms}</p>
      <Official url={s.source_url} label={o.metadata?.school_type?'장학재단 공개 파일 안내':'원문 열기'} demo={s.source_mode==='demo'}/></div>)}
      {o.metadata?.homepage&&<Official url={o.metadata.homepage} label="운영기관 홈페이지" demo={false}/>}
      {o.candidate||o.source_mode==='demo'?<Official url={o.apply_url} label="공식 접수처 열기" demo={o.source_mode==='demo'}/>:<p>접수처 이동 보류 · {o.status}</p>}
      <p>신청은 공식 접수처에서 진행합니다.</p>
    </section>
    {!o.referenceOnly&&!o.archived&&<section><h2>활동으로 저장</h2><Form label="일정·로드맵에 담기" submit={async data=>{
      await api('tasks',{source_opportunity_id:id,day:data.get('day'),stage:Number(data.get('stage'))});setAdded(true);
    }}><label>활동 날짜<input required type="date" name="day" defaultValue={o.status==='마감'&&o.source_mode!=='demo'?'':o.ends_on?.length>10?koreaDay(new Date(o.ends_on)):o.ends_on}/></label>
      <label>로드맵 단계<select name="stage">{steps.map((s,i)=><option value={i+1} key={s}>{s}</option>)}</select></label></Form>
      {added&&<><p role="status" className="success">활동을 저장했어요.</p><Row href="/study">일정에서 보기</Row><Row href="/roadmap">로드맵에서 보기</Row></>}
    </section>}
    {!o.referenceOnly&&<details><summary>자료 오류 신고</summary>{sent?<p role="status">담당자 검토를 요청했어요.</p>:<Form label="수정 요청 보내기" submit={async data=>{
      await api('data_error_reports',{target_id:id,target_type:'opportunity',reason:data.get('reason')});setSent(true);
    }}><label>수정이 필요한 내용 (개인정보 제외)<input name="reason" required minLength={2} maxLength={500}/></label></Form>}</details>}
  </>}</>;
}
export function Support({id}:{id?:string}){
  const query=useSearchParams().toString();
  return <div className="support">{id?<Detail key={id} id={id} query={query}/>:<Listings query={query} key={query}/>}</div>;
}
export function Linked({page}:{page:string}){
  const alerts=page==='notifications';
  const {data,status}=useData<{items:(Task|Alert)[]}>(alerts?'notifications':'tasks');
  return <section><h2>{alerts?'찜한 공고 변경':'저장한 지원 활동'}</h2>{status}
    {data?.items.length===0&&<p>아직 연결된 목록이 없어요.</p>}
    {data?.items.map(item=><Row href={'/support/'+item.source_opportunity_id} key={item.source_opportunity_id+('created_at' in item?item.created_at:'')}>
      {page==='roadmap'?<MapPin aria-hidden/>:<CalendarDays aria-hidden/>}{'stage' in item?`${item.day} · ${steps[item.stage-1]}`:koreaTime(new Date(item.created_at).toISOString())} · {item.title}
    </Row>)}<Row href="/support">지원정보 찾기</Row></section>;
}

type Center={id:string,title:string,region:string,contact?:string,source_url:string,dataset_id:string,source_mode:string,metadata:{address?:string,hours?:string}};
export function CenterGuide(){
  const [region,setRegion]=useState('');
  return <section><h2>청소년상담복지센터 찾기</h2><label>시도·시군구<input value={region} onChange={event=>setRegion(event.target.value)} placeholder="지역을 입력해 주세요"/></label>
    <Centers key={region} region={region.trim()}/></section>;
}
function Centers({region}:{region:string}){
  const {data,status}=useData<{items:Center[]}>('resources?kind=기관&dataset_id=15109781&region='+encodeURIComponent(region));
  return <>{status}{data?.items.length===0&&<p>해당 지역에서 확인된 센터 자료가 없어요. 지역 조건을 바꿔 보세요.</p>}
    {data?.items.map(c=><article className="entry" key={c.id}><h2>{c.title}</h2><p>{c.region} · {c.metadata.address} · {c.metadata.hours||'운영시간 미확인'}</p>
      <p>공식 문의 {c.contact||'미확인'}</p><Official label="기관 자료 확인" url={c.source_url} demo={c.source_mode==='demo'}/></article>)}</>;
}