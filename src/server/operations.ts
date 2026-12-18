import 'server-only';
import {z} from 'zod';
import {usesPublished} from './catalog/published.mjs';
import type {Store} from './store';
import {Failure,uuid} from '@/lib/contracts';
import {koreaDay} from '@/lib/support';
import {forecast,period,policyCSV,sources,statistics,type Trend,type Supply,type Policy,type ImportData} from '@/lib/operations';
import {message} from '@/lib/classroom';
export async function operations(store:Store,request:Request,path:string[],body:unknown,demo:boolean){
 const [root,name,id,sub]=path,method=request.method,params=new URL(request.url).searchParams;
 const get=method==='GET',add=method==='POST',patch=method==='PATCH';
 const call=(op:string,data:object={})=>store.rpc!('operator_action',{cmd:{op,...data}});
 if(root==='announcements'&&get&&!name)return {items:await call('visible')};
 if(root!=='admin'||store.me.role!=='admin'||path.length>4)throw new Failure('not_found');
 if(name==='dashboard'&&get&&!id){
   const end=z.iso.date().parse(params.get('end')||koreaDay(new Date()));
   const start=z.iso.date().parse(params.get('start')||end.slice(0,7)+'-01');
   const region=z.string().trim().max(80).parse(params.get('region')??'');
   if(start>end)throw new Failure('invalid_input');
   const data=await call('dashboard',{start,end,region}) as {users:number};
   return {start,end,region,counts:region&&data.users<10?null:data};
 }
 if(['members','monitor','audit_logs','staff','data_error_reports'].includes(name)&&get&&!id)return {items:await call(name)};
 if(name==='matches'&&get&&!id)return {items:await store.rpc!('meeting_action',{cmd:{op:'list'}})};
 if(name==='members'&&id&&!sub&&patch)return call('member',{id:uuid.parse(id),...z.strictObject({action:z.enum(['check','limit','release','recheck'])}).parse(body)});
 if(name==='tickets'&&id&&sub==='assign'&&patch)return call('assign',{id:uuid.parse(id),...z.strictObject({staff:uuid}).parse(body)});
 if(name==='flags'&&id&&sub==='decision'&&patch){
  const info=z.strictObject({resolution:z.enum(['연계 안내','검토 완료','참여 제한']),center_id:uuid.optional(),restrict:z.enum(['student','mentor']).optional()}).parse(body);
  if((info.resolution==='참여 제한')!==!!info.restrict)throw new Failure('invalid_input');
  if(info.center_id&&!(await store.catalog({op:'resources'}) as {id:string;dataset_id:string}[]).some(r=>r.id===info.center_id&&r.dataset_id==='15109781'))throw new Failure('invalid_input');
  return call('decision',{id:uuid.parse(id),...info});
 }
 if(name==='imports'&&!id){
   if(get){
    const data=await call('imports') as ImportData;
    return {...data,stats:statistics(data),demo,published:usesPublished()};
   }
   if(add){
    if(usesPublished()){
      z.strictObject({dataset:z.literal('public')}).parse(body);
      return store.catalog({op:'reimport',id:'public'});
    }
    const {dataset}=z.strictObject({dataset:z.enum(sources)}).parse(body);
    if(demo){
      if(!sources.slice(0,4).includes(dataset))throw new Failure('forbidden');
      return store.catalog({op:'reimport',id:dataset});
    }
    return call('queue',{dataset});
   }
 }
 if(name==='data_error_reports'&&patch&&id&&!sub)return call('correction',{id:uuid.parse(id),...z.strictObject({resolution:message,status:z.enum(['confirmed','corrected','dismissed'])}).parse(body)});
 if(name==='announcements'&&!sub){
   if(!id&&get)return {items:await call('announcements')};
   if(!id&&add||id&&patch)return call('notice',{id:id&&uuid.parse(id),...z.strictObject({body:message,visible:z.boolean(),audience:z.enum(['all','student','mentor'])}).parse(body)});
 }
 if(name==='policy_reports'){
   if(!id&&(get||add)){
    const p=period.parse(params.get('period')||koreaDay(new Date()).slice(0,7));
    const rows=await call('trend') as Trend[];
    const resources=(await store.catalog({op:'resources'}) as (Supply&{kind:string;source_mode:string})[]).filter(r=>r.kind==='지역집계'&&(demo&&!usesPublished())===(r.source_mode==='demo'));
    const items=forecast(p,rows,resources).map(r=>({...r,resources:r.resources.map(({region,period,title,unit,value,collected_on})=>({region,period,title,unit,value,collected_on}))}));
    if(!add)return {items,period:p,demo};
    if(!items.length)throw new Failure('invalid_state','집계 가능한 지역이 없어요.');
    return call('snapshot',{period:p,items});
   }
   if(id&&get&&sub==='download'){
     const rows=await call('download',{id:uuid.parse(id)}) as Policy[];
     return new Response(policyCSV(rows,demo),{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="eeon-policy.csv"','Cache-Control':'private, no-store'}});
   }
 }
 throw new Failure('not_found');
}
