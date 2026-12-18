// Offline only. No application keys, network transport or production database.
import {existsSync,mkdirSync,writeFileSync,renameSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {inbox} from './providers/inbox.mjs';
import {fromFile} from './providers/files.mjs';
import {ensure,Invalid,normalize} from '../src/server/catalog/normalize.mjs';
import {kosaf,publicRows,checkPublished} from '../src/server/catalog/published.mjs';
import {countOpportunities} from './providers/counts.mjs';
import {adapters} from './providers/index.mjs';
import {xml} from './providers/transport.mjs';

const today=new Date(Date.now()+32400000).toISOString().slice(0,10);
const has=name=>existsSync('data/inbox/'+name);
function settings(code){
  const cfg=JSON.parse(inbox(code+'.json'));
  ensure(cfg.approved===true&&cfg.asOf&&cfg.terms?.trim()&&cfg.version?.trim(),'approval');
  return {...cfg,dataset:code,demo:false,api:Object.hasOwn(adapters,code),collected:today};
}
// Replay the team's saved list and detail bodies through the same provider adapters.
// Responses contain only provider payloads. Never read HTTP logs, request URLs or headers.
async function replay(id,options,bodies){
  const [provider,adapter]=adapters[id];
  const parse=(payload,marker)=>{
    if(marker)return xml(payload,marker);
    const body=typeof payload==='string'?JSON.parse(payload):payload;
    ensure(body&&typeof body==='object'&&!Array.isArray(body),'schema');
    return body;
  };
  const results=[];
  for(const [index,body] of bodies.pages.entries()){
    const page=await adapter.list((_,params,marker)=>parse(body,marker),index+1,50,options);
    ensure(Array.isArray(page.rows)&&page.rows.length,'schema');
    for(const item of page.rows){
      const row=await adapter.map((_,params,marker)=>{
        const key=params.seq??params.majorSeq??params.servId??params['cond[서비스ID::EQ]'];
        ensure(key&&bodies.details&&Object.hasOwn(bodies.details,key),'missing_detail');
        return parse(bodies.details[key],marker);
      },item,options);
      results.push(normalize(row.kind?'resources':'opportunities',id,{provider,source_mode:'api',...row},
        {...options,url:options.url||(!['jobs','MAJOR'].includes(id)?`https://www.data.go.kr/data/${id}/openapi.do`:undefined)}));
    }
  }
  return results;
}
try{
  const all=[];
  for(const code of [...kosaf,'opportunities','resources','admissions',...Object.keys(adapters)]){
    const api=Object.hasOwn(adapters,code);
    const input=code+(api?'.responses.json':'.csv');
    if(!has(input)){
      if(kosaf.includes(code)&&has(code+'.json'))throw new Invalid('missing_input');
      continue;
    }
    const options=settings(code);
    const entries=api?await replay(code,options,JSON.parse(inbox(input))):fromFile(code,inbox(input,options.encoding),options);
    const seen=new Map();
    for(const e of entries){
      ensure(!seen.has(e.source_id)||seen.get(e.source_id)===e.digest,'source_conflict');
      if(!seen.has(e.source_id))all.push(e);
      seen.set(e.source_id,e.digest);
    }
    console.log(JSON.stringify({dataset:code,rows:entries.length,sources:seen.size,review:entries.filter(e=>e.row.review).length}));
  }
  if(!all.length){
    console.log('공개 파일 없음 · 이전 저장본을 유지합니다.');
  }else{
    const out=checkPublished(publicRows(all));
    const notices=out.filter(e=>e.type==='opportunities').map(e=>e.row);
    const high=notices.filter(r=>r.dataset_id==='15116988');
    const active=r=>r.opens_at&&r.closes_at&&Date.parse(r.opens_at)<=Date.now()&&Date.now()<=Date.parse(r.closes_at);
    console.log(JSON.stringify({asOf:today,universities:out.filter(e=>e.row.dataset_id==='3071171').length,
      mentionedFields:out.filter(e=>e.row.dataset_id==='funding-fields').length,
      activityFunding:notices.filter(r=>r.metadata?.topics?.includes('대외활동')).length,
      highActivity:high.filter(r=>r.metadata?.topics?.includes('대외활동')).length,
      highWithinDates:high.filter(active).length,verified:countOpportunities(notices),calls:0}));
    mkdirSync('artifacts',{recursive:true});
    const tmp='artifacts/catalog-'+randomUUID()+'.tmp';
    writeFileSync(tmp,JSON.stringify(out),{flag:'wx',mode:0o600});
    renameSync(tmp,'artifacts/catalog-public.json');
  }
}catch(e){
  console.error('공개 파일 준비 실패 · 이전 결과 유지',e instanceof Invalid?e.message:'invalid_input');process.exitCode=1;
}
