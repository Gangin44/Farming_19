import {inbox} from './providers/inbox.mjs';
import {DatabaseSync} from 'node:sqlite';
import {createClient} from '@supabase/supabase-js';
import {Invalid,datasets,ensure} from '../src/server/catalog/normalize.mjs';
import {examples,ingest,schema} from '../src/server/catalog/local.mjs';
import {adapters,collect} from './providers/index.mjs';
import {fileIds,fromFile} from './providers/files.mjs';
import {countOpportunities} from './providers/counts.mjs';
import {request} from './providers/transport.mjs';

let [mode,name]=process.argv.slice(2);
let queued;
if(mode==='worker'){
  try{
    const {data,error}=await writer().rpc('catalog_job');
    ensure(!error,'queue');
    if(!data?.job_id){console.log('대기 중인 수집 작업 없음');process.exit(0)}
    queued=data.job_id;name=data.dataset_id;mode='load';
  }catch{console.log('수집 승인과 작업자 설정을 확인하세요.');process.exit(1)}
}
const api=Object.hasOwn(adapters,name);
const id=api||fileIds.includes(name)?name:null;
const state={dataset:id,approval:'미확인',transport:'미실행',calls:0,validation:'미확인',storage:'미실행'};
function writer(){
  const {EEON_IMPORT_URL:url,EEON_IMPORT_KEY:key,EEON_IMPORT_APPROVED:flag}=process.env;
  ensure(url&&/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url)&&key&&flag==='yes','write_blocked');
  return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
}
async function run(){
  if(mode==='status'){
    for(const dataset of [...Object.keys(adapters),...fileIds])console.log(JSON.stringify({...state,dataset,approval:dataset==='15057683'?'키 없음 · 이용조건 확인 필요':'미확인'}));
    return;
  }
  if(mode==='demo'){
    const db=new DatabaseSync(':memory:');db.exec('create table profiles(user_id text primary key);create table cases(case_id text primary key,title text)');schema(db);
    for(const type of datasets)for(let pass=1;pass<=2;pass++)console.log(type,pass,ingest(db,type,()=>examples(type)));
    const counts=countOpportunities(db.prepare('select payload from opportunities').all().map(o=>JSON.parse(o.payload)));
    db.close();console.log(JSON.stringify({mode:'demo',...counts}));return;
  }
  if(mode==='metrics'){
    const {data,error}=await writer().rpc('catalog_metrics');ensure(!error,'metrics');console.log(JSON.stringify(data));return;
  }
  ensure(id&&['sample','check','load'].includes(mode),'dataset');
  const cfg=JSON.parse(inbox(id+'.json'));
  ensure(cfg.approved===true&&cfg.terms?.trim()&&cfg.version?.trim()&&cfg.asOf,'approval');state.approval='팀 확인';
  const options={...cfg,dataset:id,demo:false,api,collected:new Date(Date.now()+32400000).toISOString().slice(0,10)};
  if(id==='jobs'||id==='MAJOR')ensure(options.url,'source_url');
  if(mode==='load')writer();
  const getter=(url,params,xml)=>request(url,params,process.env,state,xml);
  let batch;
  if(api){
    const limit=Number(cfg.maxCalls??2);
    ensure(Number.isSafeInteger(limit)&&limit>0,'quota');
    batch=await collect(id,(...args)=>{ensure(state.calls<limit,'quota');return getter(...args)},options,mode!=='load');
  }else{
    const text=inbox(id+'.csv',cfg.encoding);state.transport='파일 읽음';state.validation='실패';
    const rejected=[];
    batch=fromFile(id,text,options,error=>rejected.push(error));
    if(id==='3071171'){
      state.valid=batch.length;
      state.rejected=rejected.length;
      state.amounts={decimal:batch.filter(e=>e.row.value.includes('.')).length,zero:batch.filter(e=>/^0+(?:\.0+)?$/.test(e.row.value)).length};
      if(rejected.length){
        state.errors=rejected;
        throw new Invalid('tuition_rows');
      }
    }
    if(mode==='sample')batch=batch.slice(0,1);
  }
  ensure(batch.length,'empty');state.validation='실패';
  const seen=new Map();
  for(const entry of batch){
    ensure(!seen.has(entry.source_id)||seen.get(entry.source_id)===entry.digest,'source_conflict');
    seen.set(entry.source_id,entry.digest);
  }
  state.validation='성공';state.count=batch.length;state.review=batch.filter(x=>x.row.review).length;
  state.type=batch[0].type;
  if(mode==='check'&&state.type==='opportunities')state.metrics=countOpportunities(batch.map(e=>e.row));
  if(mode==='sample'){
    state.first_source_id=batch[0].source_id;
    if(['15028252','15116988','3071171'].includes(id))state.mapping_id=batch[0].row.external_id;
  }
  if(mode==='load'){
    const {data,error}=await writer().rpc('import_catalog',{dataset:id,batch});
    ensure(!error,'storage');state.storage='성공';state.summary=data;
  }
  console.log(JSON.stringify(state));
}
try{await run()}catch(e){
  const code=e instanceof Invalid?e.message:e.code==='ENOENT'?'missing_input':'invalid_format';
  if(mode==='load'&&id&&state.approval==='팀 확인'){
    state.storage='실패';
    try{const {error}=await writer().rpc('catalog_failure',{dataset:id,reason:code});state.failure_recorded=!error}catch{state.failure_recorded=false}
  }
  console.log(JSON.stringify({...state,code}));process.exitCode=1;
}finally{
  if(queued)try{
    const {error}=await writer().rpc('catalog_job',{job:queued,result:process.exitCode?'failed':'success'});
    if(error)throw new Invalid('queue');
  }catch{console.log('작업 상태 갱신 실패 · 담당자 대조 필요');process.exitCode=1}
}
