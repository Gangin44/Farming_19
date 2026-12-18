import 'server-only';
import {z} from 'zod';
import {usesPublished} from './published.mjs';
import type {Store} from '../store';
import {Failure,uuid} from '@/lib/contracts';
import {categories,gradeNumber,statusFor,type Evidence,type Notice,type Card} from '@/lib/support';

type Item=Notice&{saved:boolean,sources:Evidence[]};
export type Command={op:string,id?:string,query?:string,category?:string,reason?:string,day?:string,stage?:number,target_type?:string,grade?:number|null,region?:string,at?:string,cursor?:number,limit?:number,scope?:string,saved?:boolean,candidate?:boolean,onlyCurrent?:boolean};
export type Catalog=(cmd:Command)=>Promise<unknown>;
const report=z.strictObject({target_type:z.enum(['opportunity','resource','admission_rule']),target_id:uuid,reason:z.string().trim().min(2).max(500)});
const task=z.strictObject({source_opportunity_id:uuid,day:z.iso.date(),stage:z.number().int().min(1).max(5)});
const filters=z.object({q:z.string().trim().max(100).default(''),category:z.enum(categories).optional(),region:z.string().trim().max(80).optional(),grade:z.coerce.number().int().min(1).max(12).optional(),cursor:z.coerce.number().int().min(0).max(1000000).default(0)});
export async function route(store:Store,req:Request,path:string[],body:unknown){
  const [resource,id]=path,params=new URL(req.url).searchParams;
  const read=req.method==='GET';
  if(path.length>2)throw new Failure('not_found');
  if(!read){
    if(store.me.role!=='student')throw new Failure('forbidden');
    if(resource==='data_error_reports'&&req.method==='POST'&&!id){
      const data=report.parse(body);return store.catalog({op:'report',id:data.target_id,target_type:data.target_type,reason:data.reason});
    }
    if(resource==='bookmarks'&&['PUT','DELETE'].includes(req.method)){
      z.strictObject({}).parse(body);return store.catalog({op:req.method==='PUT'?'save':'remove',id:uuid.parse(id)});
    }
    if(resource==='tasks'&&req.method==='POST'&&!id){
      const data=task.parse(body);
      if(!(await store.account.read()).allowed.includes('profile'))throw new Failure('forbidden');
      return store.catalog({op:'task',id:data.source_opportunity_id,day:data.day,stage:data.stage});
    }
    throw new Failure('not_found');
  }
  if(resource==='data_error_reports'&&store.me.role!=='admin')throw new Failure('forbidden');
  if(resource==='tasks'&&!(await store.account.read()).allowed.includes('profile'))throw new Failure('forbidden');
  if(resource==='opportunities'&&id)uuid.parse(id);
  else if(id||resource==='bookmarks')throw new Failure('not_found');
  const f=filters.parse(Object.fromEntries(params));
  if(resource==='opportunities'&&usesPublished()){
    const p=(await store.account.read()).profile;
    const user=p&&'grade' in p?p:null;
    const scope=z.enum(['all','school','college']).parse(params.get('scope')??'all');
    return store.catalog({op:'public_list',id,query:f.q,category:f.category,cursor:f.cursor,grade:f.grade??gradeNumber(user?.grade??''),
      region:f.region??user?.region??'',scope,at:new Date().toISOString(),saved:params.get('saved')==='1',
      candidate:!id&&params.get('candidate')==='1',onlyCurrent:params.get('current')==='1'});
  }
  const rows=await store.catalog({op:resource,id,query:id?'':f.q,category:id?undefined:f.category}) as Record<string,unknown>[];
  function list(items:unknown[]){return {items:items.slice(f.cursor,f.cursor+30),total:items.length,next_cursor:f.cursor+30<items.length?String(f.cursor+30):null}}
  if(resource!=='opportunities'){
    const tests=resource==='resources'?['kind','dataset_id','subject','period','unit']:resource==='admission_rules'?['admission_year','school','major','track']:['stage','day'];
    return list(rows.filter(r=>tests.every(k=>!params.get(k)||String(r[k])===params.get(k))&&(!f.region||String(r.region??'').includes(f.region))&&(!f.q||[r.title,r.description,r.school,r.major].join(' ').includes(f.q))));
  }
  const p=(await store.account.read()).profile;
  const student=p&&'grade' in p?p:null;
  const test=process.env.APP_MODE==='demo'&&!!process.env.EEON_TEST_DB;
  const now=test?new Date('2026-12-18T03:00:00Z'):new Date();
  const grade=f.grade??gradeNumber(student?.grade??'');
  const region=f.region??student?.region??'';
  const items=(rows as unknown as Item[]).map(r=>({...r,...statusFor(r,grade,region,now)}));
  const live=process.env.APP_MODE==='live'&&store.me.role==='student';
  if(id){
    if(items[0])return items[0];
    if(live){
      const page=await store.catalog({op:'references',id}) as {items:Card[]};
      if(page.items[0])return page.items[0];
    }
    throw new Failure('not_found');
  }
  const priority=(r:typeof items[number])=>r.candidate?0:r.status==='마감'?2:1;
  items.sort((a,b)=>priority(a)-priority(b)||(a.ends_on||'9999').localeCompare(b.ends_on||'9999'));
  const filtered=items.filter(r=>(params.get('saved')!=='1'||r.saved)&&(params.get('candidate')!=='1'||r.candidate));
  if(!live)return {...list(filtered),grade,region};
  const scope=z.enum(['all','school','college']).parse(params.get('scope')??'all');
  const verified=filtered.filter(r=>scope==='all'||(r.audience==='college'?'college':'school')===scope)
    .filter(r=>params.get('current')!=='1'||['상시','오늘 마감','접수 중'].includes(r.status));
  const pending=['saved','candidate','current'].some(k=>params.get(k)==='1')?{items:[],total:0}:
    await store.catalog({op:'references',scope,query:f.q,category:f.category,cursor:Math.max(0,f.cursor-verified.length)}) as {items:Card[],total:number};
  const total=verified.length+pending.total;
  return {items:[...verified.slice(f.cursor,f.cursor+30),...pending.items].slice(0,30),total,verified:verified.length,
    references:pending.total,next_cursor:f.cursor+30<total?String(f.cursor+30):null,grade,region};
}
