import 'server-only';
import {createClient} from '@supabase/supabase-js';
import {z} from 'zod';
import {Failure} from '@/lib/contracts';
import type {Store} from '../store';
import {requirePreview} from '../preview';
import type {LiveSettings} from '../config';
import {provider,readSettings,EMBED,dimensions,indexChunk,type Chunk,type Ledger} from './provider';

export function liveProvider(store:Store,settings:LiveSettings){
  const cfg=readSettings(process.env);
  const writer=process.env.SUPABASE_SECRET_KEY;
  if(!cfg||!writer||cfg.logging&&settings.policy!=='test_only')return;
  // Isolated writer, never attach the user's cookies. Normal reads and saves use the session RPCs.
  const worker=createClient(settings.endpoint,writer,{auth:{persistSession:false,autoRefreshToken:false}});
  const call=async(name:string,params:Record<string,unknown>)=>{
    const {data,error}=await worker.rpc(name,params);
    if(error)throw new Failure('unavailable');
    return data;
  };
  const ledger:Ledger={
    async reserve(charge){
      if(settings.policy==='test_only')await requirePreview(worker);
      const status=await call('ai_reserve',{bid:cfg.budget,uid:store.me.user_id,app_limit:cfg.limit,
        job:{...charge,messages:cfg.logging?charge.messages:null},log_enabled:cfg.logging});
      return status==='new'?'new':status==='existing'?'existing':'blocked';
    },
    async finish(outcome){
      await call('ai_finish',{bid:cfg.budget,outcome});
    },
  };
  return provider(cfg.key,cfg.rates,ledger,fetch);
}

export async function adminAction(store:Store,settings:LiveSettings,action:string,body:unknown){
  if(store.me.role!=='admin'||!store.rpc)throw new Failure('forbidden');
  if(action==='prompts'){
    const data=z.strictObject({request_id:z.uuid()}).parse(body);
    if(settings.policy!=='test_only'||process.env.APP_PROMPT_LOGGING!=='on')throw new Failure('forbidden');
    return store.rpc('ai_prompt_export',{rid:data.request_id});
  }
  if(action!=='index')throw new Failure('not_found');
  const {cursor}=z.strictObject({cursor:z.number().int().nonnegative().default(0)}).parse(body);
  const api=liveProvider(store,settings);
  if(!api)throw new Failure('unavailable');
  const cmd={model_name:EMBED,dims:dimensions};
  const chunks=await store.rpc('ai_documents',{offset_n:cursor}) as Chunk[];
  const stats={indexed:0,reused:0,no_terms:0};
  for(const chunk of chunks){
    const status=await indexChunk(chunk,api,async(hash,vector)=>
      await store.rpc!('ai_link_chunk',{...cmd,doc:chunk.document_id,revision:chunk.version,part:chunk.position,
        digest:hash,embedding_text:vector?JSON.stringify(vector):null,expected_body:chunk.body})===true);
    stats[status]++;
  }
  return {...stats,next_cursor:chunks.length===10?cursor+10:null};
}
