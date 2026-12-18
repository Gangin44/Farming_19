'use client';
import Link from 'next/link';
import {useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {useLoad} from '@/components/data';
import {deadline,type Results} from '@/lib/support';
import {Row} from '@/components/ui';
import type {RecommendationResult as Result,RecommendationItem as Item} from '@/server/ai';

export function amount(item:Item){
  const raw=item.tuition;
  if(!raw)return item.amount??'등록금 미확인';
  const [part,decimal]=raw.split('.');
  return part.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(decimal?'.'+decimal:'')+'원';
}
function Origin({item,data}:{item:Item;data:Result}){
  const source=data.evidence.find(e=>item.source_ids.includes(e.source_id));
  return source&&<p className="caption">{source.provider} · 기준 {source.as_of}　<a href={source.url} target="_blank" rel="noreferrer noopener">출처 보기 ↗</a></p>;
}
function Terms({list,data,q}:{list:Item[];data:Result;q:string}){
  const [limit,more]=useState(10);
  const matching=list.filter(i=>i.title.includes(q));
  const count=matching.filter(i=>i.fieldMention).length;
  const related=matching.filter(i=>i.score>0).length;
  return <>
    <p className="resultCount">검색 결과 {matching.length}개{related>0?' · 관심 분야 관련 '+related+'개':''}</p>
    {count>0&&<p className="libraryNote">장학재단 자료에 나온 학과명입니다. 학교별 개설 여부는 입학처에서 확인하세요.</p>}
    {matching.slice(0,limit).map(item=><details className="entry fieldEntry" key={item.id}>
      <summary><strong>{item.title}</strong><small>{item.score>0?'관심 분야 관련':item.fieldMention?'학자금 자료':'학과 자료'}</small></summary>
      <p>{item.fieldMention?item.reason.split('. ')[0]+'.':item.reason}</p>
      {item.exampleId&&<Row href={'/support/'+item.exampleId}>명칭이 나온 자료 · {item.exampleTitle}</Row>}
      {item.fieldMention&&<Row href={'/support?q='+encodeURIComponent(item.title)}>관련 학자금 검색</Row>}
      <Row href={'/roadmap?major='+encodeURIComponent(item.title)}>목표 학과로 계획 비교</Row>
      <Origin item={item} data={data}/>
    </details>)}
    {!matching.length&&<p role="status">자료에서 해당 명칭을 찾지 못했어요. 다른 키워드로 검색해 보세요.</p>}
    {matching.length>limit&&<button onClick={()=>more(limit+10)}>학과 더 보기 ({limit}/{matching.length})</button>}
  </>;
}
export function Tuition({list,data}:{list:Item[];data:Result}){
  const [term,setTerm]=useState('');
  const [region,setRegion]=useState('');
  const [order,setOrder]=useState('');
  const [type,setType]=useState('');
  const [ownership,setOwnership]=useState('');
  const [limit,setLimit]=useState(12);
  const params=useSearchParams();
  const [comparison,setComparison]=useState<Item[]>(()=>{
    const ids=[...new Set(params.getAll('compare'))].slice(0,3);
    return ids.flatMap(id=>list.filter(u=>u.id===id&&u.tuition));
  });
  const areas=[...new Set(list.map(i=>i.region).filter(Boolean))].sort();
  const types=[...new Set(list.map(i=>i.schoolType).filter(Boolean))].sort();
  const owners=[...new Set(list.map(i=>i.establishment).filter(Boolean))].sort();
  const rows=list.filter(i=>(!region||region===i.region)&&(!type||type===i.schoolType)&&(!ownership||ownership===i.establishment)&&i.title.replaceAll(' ','').includes(term.replaceAll(' ','')));
  rows.sort((a,b)=>{
    if(order&&a.tuition&&b.tuition){
      if(Number(a.tuition)===0||Number(b.tuition)===0)return Number(Number(a.tuition)===0)-Number(Number(b.tuition)===0);
      return (Number(a.tuition)-Number(b.tuition))*(order==='low'?1:-1);
    }
    return a.title.localeCompare(b.title,'ko');
  });
  return <>
    <label>대학 검색<input type="search" value={term} onChange={e=>{setTerm(e.target.value);setLimit(12)}} placeholder="대학 이름을 입력하세요"/></label>
    <div className="pair tuitionFilters">
      <label>지역<select value={region} onChange={e=>{setRegion(e.target.value);setLimit(12)}}><option value="">전국</option>
        {areas.map(a=><option key={a}>{a}</option>)}</select></label>
      <label>정렬<select value={order} onChange={e=>{setOrder(e.target.value);setLimit(12)}}><option value="">이름순</option><option value="low">등록금 낮은순</option><option value="high">등록금 높은순</option></select></label>
    </div>
    {(types.length>0||owners.length>0)&&<details className="schoolFilters"><summary>학제·설립 구분{type||ownership?' · '+[type,ownership].filter(Boolean).join(' / '):''}</summary>
      <div className="pair">
        <label>학제<select value={type} onChange={e=>{setType(e.target.value);setLimit(12)}}><option value="">전체 학제</option>{types.map(t=><option key={t}>{t}</option>)}</select></label>
        <label>설립 구분<select value={ownership} onChange={e=>{setOwnership(e.target.value);setLimit(12)}}><option value="">전체 설립 구분</option>{owners.map(t=><option key={t}>{t}</option>)}</select></label>
      </div></details>}
    <p className="resultCount" aria-live="polite">검색 결과 {rows.length}곳 · 비교 선택 {comparison.length}/3</p>
    <p className="libraryNote">연간 평균 금액으로, 학과별 납부액과 다를 수 있습니다.</p>
    {!!comparison.length&&<section className="compareFees" aria-label="등록금 비교"><h3>선택한 대학</h3>
      {comparison.map(i=><div className="feePair" key={i.id}>
        <div><strong>{i.title}</strong><small>{i.year}년 · {amount(i)}</small></div>
        <button className="textAction" aria-label={i.title+' 비교에서 빼기'} onClick={()=>setComparison(comparison.filter(e=>e.id!==i.id))}>빼기</button>
      </div>)}
      {comparison.length>=2&&comparison.every(i=>Number(i.tuition)>0&&i.year===comparison[0].year)&&<p>최고·최저 차이　<strong>{(Math.max(...comparison.map(i=>Number(i.tuition)))-Math.min(...comparison.map(i=>Number(i.tuition)))).toLocaleString('ko-KR',{maximumFractionDigits:6})}원</strong></p>}
    </section>}
    {rows.slice(0,limit).map(i=>{
      const selected=comparison.some(o=>o.id===i.id);
      return <div className="feeRow" key={i.id}>
        <div><strong>{i.title}</strong><span>{[i.region,i.schoolType,i.establishment,i.year&&i.year+'년'].filter(Boolean).join(' · ')}</span></div>
        <div className="feeValue"><strong>{amount(i)}</strong><button className="textAction" disabled={!i.tuition||(!selected&&comparison.length>=3)}
          aria-label={i.title+' 비교'} aria-pressed={selected} onClick={()=>setComparison(selected?comparison.filter(e=>e.id!==i.id):[...comparison,i])}>{selected?'비교 취소':'비교'}</button></div>
        <details><summary>자료와 진학 계획</summary><p>{i.reason}</p>
          {i.tuition&&Number(i.tuition)===0&&<p>원본에는 0원으로 기록되어 있어요. 등록금 면제 여부는 학교에 문의해 주세요.</p>}
          <Origin item={i} data={data}/><Row href={'/roadmap?school='+encodeURIComponent(i.title)}>목표 학교로 계획 비교</Row></details>
      </div>;
    })}
    {rows.length===0&&<p role="status">일치하는 대학이 없어요. 지역 또는 이름을 확인해 주세요.</p>}
    {rows.length>limit&&<button onClick={()=>setLimit(limit+12)}>대학 더 보기 ({limit}/{rows.length})</button>}
  </>;
}
export function Published({data}:{data:Result}){
  const params=useSearchParams();
  const [tab,select]=useState(params.get('view')==='schools'?1:0);
  const [q,setQ]=useState(params.get('major')?.slice(0,80)??'');
  return <section className="published">
    <h2 className="sr-only">진로·진학 탐색</h2>
    <div className="recTabs" role="group" aria-label="공개 자료">
      {['학과','대학·등록금','직업','진로경로'].map((t,i)=><button key={t} aria-pressed={tab===i} onClick={()=>{select(i);setQ('')}}>{t}</button>)}
    </div>
    {tab===0&&<>
      <label>학과 검색<input type="search" value={q} onChange={e=>setQ(e.target.value)} placeholder="학과나 학부 이름을 입력하세요"/></label>
      <Terms key={q} list={data.majors} data={data} q={q.trim()}/>
    </>}
    {tab===1&&<Tuition list={data.universities} data={data}/>}
    {tab===2&&<>
      {!data.careers.length&&<p>현재 제공되는 자료에는 직업 정보가 없습니다.</p>}
      {data.careers.map(item=><details className="entry" key={item.id}><summary>{item.title}</summary><p>{item.reason}</p><Origin item={item} data={data}/></details>)}
      <Row href="/support?category=진로체험">진로체험 관련 지원 찾기</Row></>}
    {tab===3&&<>
      <h3>목표에 맞는 다음 활동</h3>
      {data.plan.map(p=><p key={p.step}>{p.step}. {p.title} · {p.detail}</p>)}
      {!data.plan.length&&<p>관심 학과를 정하면 학자금 자료를 바탕으로 학습 계획을 세울 수 있어요.</p>}
      <Row href="/support?category=대외활동">대외활동 관련 지원 찾아보기</Row>
      <Row href="/roadmap">진학 계획 비교와 로드맵</Row>
      <p className="caption">연결된 비식별 학생 사례가 없어 유사도와 직군 순위는 제공하지 않아요.</p>
    </>}
  </section>;
}
export function FundingPreview(){
  const {data,status}=useLoad<Results>('opportunities?scope=school&current=1');
  return <section className="fundingList"><div className="sectionHead"><h2>모집 기간 내 학자금</h2><Link href="/support?scope=school&current=1">전체 보기</Link></div>
    {status}
    {data&&<><p className="caption">{data.total}건 · 신청 전 자격과 접수처 확인</p>
      {data.items.slice(0,3).map(r=><Row key={r.opportunity_id} href={'/support/'+r.opportunity_id}>
        <span className="fundingTitle">{r.title}<small>{r.metadata?.agency||r.provider} · {r.continuous?'상시':deadline(r.ends_on)+' 마감'}</small></span></Row>)}
      {!data.total&&<Row href="/support">지난 학자금 자료 살펴보기</Row>}</>}
  </section>;
}
