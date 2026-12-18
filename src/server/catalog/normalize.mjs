import {parse} from 'csv-parse/sync';
import {createHash} from 'node:crypto';
import {z} from 'zod';

export const datasets=['opportunities','resources','cases','admissions'];
const columns={
  opportunities:'title,category,region,grade_min,grade_max,eligibility,benefit,starts_on,ends_on,source_url,apply_url,source_updated_on,collected_on',
  resources:'kind,title,region,subject,description,period,value,unit,source_url,collected_on',
  cases:'grade,math_score,language_score,interests,style,goal,career_group,major,activity',
  admissions:'admission_year,school,major,track,criterion,source_url,collected_on'
};
export class Invalid extends Error {}
export function ensure(ok,code='format'){if(!ok)throw new Invalid(code)}
export const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function stableId(parts){
  const h=hash(parts);
  return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;
}
export function csv(text,required=[]){
  const [headers,...rows]=parse(text,{bom:true,skip_empty_lines:true,trim:true,max_record_size:1000000});
  ensure(headers?.length&&headers.every(h=>h&&!['__proto__','constructor','prototype'].includes(h))&&new Set(headers).size===headers.length&&required.every(h=>headers.includes(h)),'columns');
  ensure(rows.length,'empty');
  return rows.map(row=>Object.fromEntries(headers.map((name,i)=>[name,row[i].trim()])));
}
export function publicUrl(value,demo=false){
  const url=new URL(value);
  ensure(url.protocol==='https:'&&!url.username&&!url.password&&!url.hash&&(!demo?!url.hostname.endsWith('.invalid'):url.hostname==='example.invalid')&&![...url.searchParams.keys()].some(k=>/key|auth|token|secret|signature|password/i.test(k)),'url');
  return url.href;
}
function date(value){ensure(z.iso.date().safeParse(value).success,'date');return value}
const isGrade=n=>/^(?:[1-9]|1[0-2])$/.test(n);
export function normalize(type,dataset,row,options={}){
  const demo=options.demo===true;
  const r={...row,dataset_id:dataset};
  ensure(r.provider&&r.external_id&&r.external_id.length<=300&&r.source_mode===(demo?'demo':options.api?'api':'file'));
  ensure(demo===r.external_id.startsWith('DEMO-')&&(demo||!/가상|\[예시\]|example\.invalid/i.test(JSON.stringify(row))),'mode');
  const review=options.mapping?.[r.external_id]??{};
  r.source_url=publicUrl(review.url||r.source_url||options.url,demo);
  r.terms=demo?'합성 자료 · 시연 전용':options.terms;
  r.collected_on=date(r.collected_on||options.collected);
  r.source_updated_on=date(r.source_updated_on||options.asOf||r.collected_on);
  r.version=demo?r.source_updated_on:options.version;
  ensure(r.terms?.trim()&&r.version?.trim(),'terms');
  const source_id=stableId([r.provider,dataset,r.external_id]);
  if(type==='opportunities'){
    r.category=review.category??r.category;
    ensure(r.title&&['장학','교육비','복지','멘토링','진로체험','대외활동','공모전','대회','봉사'].includes(r.category));
    for(const name of ['starts_on','ends_on','grade_min','grade_max','region','eligibility','apply_url','benefit'])r[name]=review[name]??r[name]??'';
    if(r.apply_url)r.apply_url=publicUrl(r.apply_url,demo);
    ensure([r.grade_min,r.grade_max].every(n=>!n||isGrade(n))&&(!r.grade_min||!r.grade_max||+r.grade_min<=+r.grade_max),'grade');
    const stamps=[r.starts_on,r.ends_on].map((d,i)=>{
      if(!d)return null;
      if(z.iso.date().safeParse(d).success)return Date.parse(d+(i?'T23:59:59.999':'T00:00:00')+'+09:00');
      ensure(z.iso.datetime({offset:true}).safeParse(d).success,'date');return Date.parse(d);
    });
    ensure(stamps[0]===null||stamps[1]===null||stamps[0]<=stamps[1],'period');
    r.opens_at=stamps[0]===null?null:new Date(stamps[0]).toISOString();r.closes_at=stamps[1]===null?null:new Date(stamps[1]).toISOString();
    r.continuous=review.continuous===true;
    ensure(!r.continuous||!r.ends_on,'period');
    r.audience=r.audience==='college'?'college':demo?'youth':review.audience??'unknown';
    r.review=!demo&&!(review.program&&review.round&&review.verified===true&&['youth','college'].includes(r.audience)&&(review.url||row.source_mode==='file'&&dataset==='opportunities'||options.api&&row.source_url));
    r.contact=review.contact||r.contact||'';
    r.opportunity_id=!r.review&&review.program&&review.round?stableId([demo?'demo':'real',review.program,review.round]):source_id;
  }else if(type==='resources'){
    ensure(r.title&&['기관','지역집계','학습자료','학과','직업','대학','자격'].includes(r.kind));
    if(r.kind==='지역집계')ensure(r.region&&r.period&&/^\d{4}(-(0[1-9]|1[012]))?$/.test(r.period)&&r.unit&&String(r.value).trim()&&Number.isFinite(Number(r.value)),'statistics');
    r.metadata={...r.metadata,...review.metadata,period:r.period,unit:r.unit,value:r.value};
  }else if(type==='cases'){
    ensure(isGrade(r.grade)&&[r.math_score,r.language_score].every(n=>n===''||/^\d{1,3}$/.test(n)&&+n<=100)&&r.career_group&&
      [r.math_score,r.language_score,r.interests,r.style,r.goal].some(Boolean));
    if(!demo&&review.owner_id!==undefined){
      ensure(z.uuid().safeParse(review.owner_id).success,'case_owner');
      r.owner_id=review.owner_id;
    }
  }else if(type==='admissions'){
    ensure(/^\d{4}$/.test(r.admission_year)&&r.school&&r.major&&r.track&&r.criterion);
    ensure(demo||(review.verified===true&&review.year===r.admission_year&&review.school===r.school&&review.location&&review.office===new URL(r.source_url).hostname),'admissions_review');
    r.location=demo?r.external_id:review.location;
  }else throw new Invalid('dataset');
  ensure(!/(servicekey|apikey|access_token|authorization)(=|%3d|"\s*:)/i.test(JSON.stringify(r)),'unsafe');
  delete r.embedding_allowed;
  if(!demo&&review.embedding_allowed===true&&['opportunities','resources','admissions'].includes(type))r.embedding_allowed=true;
  const content={...r};delete content.collected_on;
  return {type,source_id,row:r,digest:hash(content)};
}
export function standard(type,text,options={}){
  ensure(datasets.includes(type));
  const headers=('source_mode,provider,external_id,'+columns[type]).split(',');
  return csv(text,headers).map(row=>{
    ensure(Object.keys(row).length===headers.length,'columns');
    return normalize(type,options.dataset||type,row,options);
  });
}