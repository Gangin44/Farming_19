import {ensure,hash,stableId,publicUrl,normalize} from './normalize.mjs';

// Keep the account sandbox independent from the origin of the catalog.
export function usesPublished(){
  return process.env.APP_MODE==='demo'&&!process.env.VERCEL&&
    (process.env.EEON_CATALOG==='public'||(!process.env.EEON_TEST_DB&&process.env.EEON_CATALOG!=='examples'));
}
export const kosaf=['3071171','15116988','15028252'];

function topics(title,benefit){
  const labels=new Set();
  if(/탐방|문화체험|어학연수|해외교환|교환학생|캠프|해외연수|교육봉사단|한·일 대학생 연수|인턴십|대외활동/.test(title+' '+benefit))labels.add('대외활동');
  if(/멘토링/.test(title+' '+benefit))labels.add('멘토링');
  if(/현장실습|진로체험|직업체험|인턴십/.test(title+' '+benefit))labels.add('진로체험');
  if(/봉사/.test(title))labels.add('봉사');
  if(/대회/.test(title))labels.add('대회');
  if(/공모전/.test(title))labels.add('공모전');
  return [...labels];
}

// Extract literal field names, never infer which university offers a program.
export function mentionedMajors(value){
  const found=new Set();
  const excluded=/관련|계열|특정|해당|전공대|대학진학|장학금|학학|희망장학|^(전공|공학|우수|국내|일반|모집|대상|지원가능|전략|계약|특성화|이공계|극가유산관리)(학과|학부)$/;
  for(const match of value.matchAll(/(?<![가-힣])[가-힣]{2,13}(?:학과|학부)/gu)){
    if(!excluded.test(match[0]))found.add(match[0]);
  }
  return [...found];
}
function homepage(value){
  if(!value)return '';
  try{
    const url=new URL(publicUrl(value));
    if(url.search||url.port||!/\.(kr|edu|org|com|net)$/i.test(url.hostname))return '';
    return url.href;
  }catch{return ''}
}
function reference(entry){
  const {row:r}=entry;
  const high=r.dataset_id==='15116988';
  const grades=high?[...new Set([...(r.metadata.grade||'').matchAll(/([1-3])학년/g)].map(m=>Number(m[1])+9))].sort((a,b)=>a-b):[];
  const contiguous=grades.length>0&&grades.at(-1)-grades[0]+1===grades.length;
  if(!r.grade_min&&!r.grade_max&&contiguous){
    r.grade_min=String(grades[0]);r.grade_max=String(grades.at(-1));
  }
  const eligibility=r.eligibility.replace(r.metadata.audience+' · ','');
  const labels=topics(r.title,r.benefit);
  // Retain the provider's review flag and its recorded dates. Never treat a homepage as an application.
  r.metadata={agency:r.metadata.agency,school_type:r.metadata.audience,grade:r.metadata.grade,
    homepage:homepage(r.metadata.homepage),product:r.metadata.product,topics:labels,
    eligibility,fields:mentionedMajors([r.title,eligibility,r.benefit].join(' '))};
  return {...entry,digest:hash({...r,collected_on:undefined})};
}

export function publicRows(entries){
  const rows=[],fields=new Map(),ids=new Set();
  for(const entry of entries){
    const r=entry.row;
    ensure(r.source_mode==='file'||r.source_mode==='api','mode');
    ensure(!ids.has(entry.source_id),'duplicate_source');
    ids.add(entry.source_id);
    if(!['15116988','15028252'].includes(r.dataset_id)){rows.push(entry);continue}
    rows.push(reference(entry));
    for(const name of r.metadata.fields){
      if(!fields.has(name))fields.set(name,[]);
      fields.get(name).push(r);
    }
  }
  for(const [name,notices] of fields){
    const r=notices[0],external_id=stableId(['kosaf-field',name]);
    rows.push(normalize('resources','funding-fields',{
      provider:r.provider,external_id,source_mode:'file',source_url:r.source_url,kind:'학과',title:name,
      description:'학자금 자료 '+notices.length+'건에 명칭이 나옵니다. 대학별 개설 여부는 별도로 확인해 주세요.',
      metadata:{origin:'funding',count:notices.length,example:r.title,ref:r.opportunity_id,
        datasets:[...new Set(notices.map(o=>o.dataset_id))]}
    },{collected:r.collected_on,asOf:r.source_updated_on,version:r.version,terms:r.terms}));
  }
  return rows;
}
export function checkPublished(entries){
  ensure(Array.isArray(entries)&&entries.length,'empty');
  const ids=new Set();
  for(const {row:r,source_id,digest,type} of entries){
    ensure(['opportunities','resources','admissions'].includes(type)&&['api','file'].includes(r.source_mode),'mode');
    ensure(source_id===stableId([r.provider,r.dataset_id,r.external_id])&&!ids.has(source_id),'duplicate_source');
    ids.add(source_id);
    ensure(hash({...r,collected_on:undefined})===digest,'digest');
    publicUrl(r.source_url);
    if(r.apply_url)publicUrl(r.apply_url);
    if(r.metadata?.homepage)ensure(homepage(r.metadata.homepage)===r.metadata.homepage,'homepage');
    if(type==='opportunities')ensure(typeof r.review==='boolean'&&r.opportunity_id,'review');
    ensure(!r.external_id.startsWith('DEMO-')&&!/example\.invalid|\[예시\]|가상시|가상대|(?:servicekey|apikey|authorization|password|secret|access_token)["']?\s*[:=]/i.test(JSON.stringify(r)),'unsafe');
  }
  return entries;
}
