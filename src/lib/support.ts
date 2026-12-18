import {koreaTime} from './contracts';

export function deadline(value?:string){
  if(!value)return '미확인';
  if(value==='상시'||value.length===10)return value;
  return koreaTime(new Date(value).toISOString())+' (한국 시간)';
}
export const categories=['장학','교육비','복지','멘토링','진로체험','대외활동','공모전','대회','봉사'] as const;
export const steps=['진로 탐색','역량 개발','경험 쌓기','진학 준비','목표 달성'];
export type Evidence={provider:string,dataset_id:string,external_id:string,source_url:string,source_mode:'demo'|'api'|'file',collected_on:string,source_updated_on:string,terms:string,version:string};
export type Notice=Evidence & {opportunity_id:string,title:string,category:string,region:string,grade_min:string,grade_max:string,eligibility:string,benefit:string,starts_on:string,ends_on:string,apply_url:string,contact?:string,continuous?:boolean,audience?:string,review?:boolean,opens_at?:string|null,closes_at?:string|null,metadata?:{agency?:string,homepage?:string,grade?:string,school_type?:string,eligibility?:string,topics?:string[],fields?:string[]}};
export type Task={task_id:string,source_opportunity_id:string,title:string,day:string,stage:number};
export type Alert={source_opportunity_id:string,title:string,created_at:string};
export type Card=Notice & {referenceOnly?:boolean,archived?:boolean,sources:Evidence[],saved:boolean,status:string,candidate:boolean,questions:string[]};
export type Results={references?:number,published?:boolean,verified?:number,within_dates?:number,items:Card[],next_cursor:string|null,total:number,grade:number|null,region:string};
export function koreaDay(time:Date){return new Date(+time+32400000).toISOString().slice(0,10)}
export function gradeNumber(value:string){
  const parsed=/^(초|중|고)(?:등학교|학교|등)?\s*([1-6])(?:학년)?$/.exec(value.trim());
  if(!parsed)return /^(?:[1-9]|1[0-2])$/.test(value)?Number(value):null;
  if(parsed[1]!=='초'&&Number(parsed[2])>3)return null;
  return ({초:0,중:6,고:9}[parsed[1]]??0)+Number(parsed[2]);
}
export function statusFor(o:Notice,grade:number|null,region:string,now:Date){
  const questions:string[]=[];
  const end=o.ends_on?Date.parse(o.ends_on.length===10?o.ends_on+'T23:59:59.999+09:00':o.ends_on):NaN;
  const start=o.starts_on?Date.parse(o.starts_on.length===10?o.starts_on+'T00:00:00+09:00':o.starts_on):NaN;
  if(!grade||!o.grade_min||!o.grade_max)questions.push('내 학년도 신청할 수 있나요?');
  const areas=o.region?.split('|')??[];
  if(!o.region||(!region&&!areas.includes('전국')))questions.push('거주 지역 제한이 있나요?');
  if(!o.continuous&&(!Number.isFinite(end)||!Number.isFinite(start)))questions.push('정확한 접수 기간은 언제인가요?');
  if(!o.eligibility||/미확인|확인 필요/.test(o.eligibility)||o.review)questions.push('지원 자격과 필요한 증빙은 무엇인가요?');
  if(!o.apply_url)questions.push('어디에서 접수하나요?');
  const mismatch=grade&&((o.grade_min&&grade<Number(o.grade_min))||(o.grade_max&&grade>Number(o.grade_max)));
  const status=+now>end?'마감':o.audience==='college'?'대학 대상':mismatch?'학년 불일치':o.region&&region&&!areas.some(r=>r==='전국'||r&&(region===r||region.startsWith(r+' ')))?'지역 불일치':+now<start?'접수 예정':questions.length?'추가 확인':o.continuous?'상시':koreaDay(new Date(end))===koreaDay(now)?'오늘 마감':'접수 중';
  return {questions,status,candidate:['상시','오늘 마감','접수 중'].includes(status)};
}