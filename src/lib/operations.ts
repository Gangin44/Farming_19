import {z} from 'zod';
export const sources=['opportunities','resources','cases','admissions','15116988','15028252','3071171','jobs','MAJOR','15090532','15108347','15113968','15109781','15057683','15158665','15158666','15158955','15158684'] as const;
export type Counts={requested:number;approved:number;cancelled:number;completed:number;users:number;minutes:number;active:number};
export type Member={user_id:string;role:string;verified:boolean;limited:boolean;reviewed:boolean;verification_status?:string};
export type Monitoring={lesson_id:string;status:string;subject:string;started?:string;ended?:string;flags:number};
export type Issue={report_id:string;target_id:string;reason:string;status:string;title:string;url?:string;resolution?:string};
export type Announcement={announcement_id:string;audience:string;body:string;visible:boolean;created_at:string};
export type ImportData={runs:{dataset_id:string;status:string;created_at:string;summary:Record<string,number>}[];sources:{dataset_id:string;provider:string;mode:string;collected:string;records:number}[];jobs?:{dataset_id:string;status:string}[]};
export type DatasetStat={dataset_id:string;success:number;failed:number;lastGood?:string;state:string};
export function statistics(data:ImportData){
 return [...new Set([...data.runs,...data.sources,...data.jobs??[]].map(r=>r.dataset_id))].sort().map(dataset_id=>{
  const runs=data.runs.filter(r=>r.dataset_id===dataset_id).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
  const success=runs.filter(r=>r.status==='success'),failed=runs.filter(r=>r.status==='failed');
  return {dataset_id,success:success.length,failed:failed.length,lastGood:success[0]?.created_at,state:runs[0]?.status??'unknown'};
 });
}
export const period=z.string().regex(/^(?:19|20|21)\d{2}-(0[1-9]|1[0-2])$/);
export function month(p:string,offset:number){
 const [y,m]=period.parse(p).split('-').map(Number);
 return new Date(Date.UTC(y,m+offset-1,1)).toISOString().slice(0,7);
}
export type Trend={region:string;period:string;requests:number;people:number};
export type Supply={region:string;period:string;unit:string;value:string;title:string;collected_on:string;metadata?:{metric?:string}};
export type Policy={region:string;period:string;people:number;previous:number|null;current:number;next:string;estimate:number|null;capacity:number|null;shortage:number|null;resources:Supply[]};
export function forecast(p:string,rows:Trend[],supply:Supply[]):Policy[]{
 const eligible=rows.filter(r=>r.people>=10&&r.region&&r.region!=='미확인');
 const next=month(p,1),prev=month(p,-1);
 return eligible.filter(r=>r.period===p).map(r=>{
   const previous=eligible.find(o=>o.region===r.region&&o.period===prev)?.requests??null;
   const estimate=previous===null?null:Math.max(0,2*r.requests-previous);
   const resources=supply.filter(v=>v.region===r.region&&[next,p,prev].includes(v.period)&&String(v.value??'').trim()!==''&&Number.isFinite(Number(v.value))&&Number(v.value)>=0);
   const monthly=resources.filter(v=>v.period===next&&v.unit==='건'&&v.metadata?.metric==='monthly_match_capacity'&&Number.isInteger(Number(v.value)));
   const capacity=monthly.length===1?Number(monthly[0].value):null;
   return {period:p,region:r.region,people:r.people,previous,current:r.requests,next,estimate,capacity,shortage:capacity!==null&&estimate!==null?Math.max(0,estimate-capacity):null,resources};
 }).sort((a,b)=>a.region.localeCompare(b.region,'ko'));
}
export function cell(x:string|number|null){
 const s=String(x??'미확인').replace(/[\r\n\0]/g,' ');
 return '"'+(/^[\s\u0000-\u001f]*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"';
}
export function policyCSV(rows:Policy[],demo:boolean){
 return '\uFEFF'+[['자료','지역','신청월','참여 학생(명)','전월 신청(건)','신청(건)','예상월','수요 예상(건)','처리 가능(건)','부족(건)','공급 자료와 기준일','산식'],
 ...rows.map(r=>[demo?'가상':'집계',r.region,r.period,r.people,r.previous,r.current,r.next,r.estimate??'보류',r.capacity,r.shortage??'판단 보류',
 r.resources.map(v=>v.title+' '+v.value+v.unit+' · '+v.period+' · '+v.collected_on).join(' / ')||'미확인','직전 두 달의 증감 유지, 최소 0건'])].map(row=>row.map(cell).join(',')).join('\r\n');
}
