import {existsSync,readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const examples=process.argv[2]==='--examples';
if(examples)process.argv.splice(2,1);
const flag=process.argv.findIndex(v=>v.startsWith('--port='));
const requested=flag<0?undefined:process.argv.splice(flag,1)[0].slice(7);
if(requested!==undefined&&(!/^\d{4,5}$/.test(requested)||Number(requested)<1024||Number(requested)>65535)){
 console.error('1024~65535 사이 포트를 지정하세요.');process.exit(1);
}
const smoke=process.argv[2]==='--smoke';
const label=smoke?'test-'+randomUUID().slice(0,20):process.argv[2]??'local';
if(!/^[a-z0-9-]{1,32}$/.test(label)||process.argv.length>3||process.env.VERCEL){
 console.error('로컬에서 영문 소문자·숫자·하이픈으로 시연 이름을 정하세요.');process.exit(1);
}
if(!existsSync('.next/BUILD_ID')){
 console.error('npm run check를 먼저 실행하세요.');process.exit(1);
}
if(!examples)await import('./prepare-public.mjs');
if(process.exitCode)process.exit(process.exitCode);
const probe=createServer();
probe.listen(requested!==undefined?Number(requested):smoke?0:3180,'127.0.0.1');
try{await once(probe,'listening')}catch(e){
  if(e.code!=='EADDRINUSE')throw e;
  console.error('포트를 사용 중입니다. 실행 명령 뒤에 --port=3181 등 다른 포트를 지정하세요.');process.exit(1);
}
const port=probe.address().port,origin='http://127.0.0.1:'+port;
await new Promise(resolve=>probe.close(resolve));
const blank=Object.fromEntries(Object.keys(parseEnv(readFileSync('.env.example','utf8'))).map(k=>[k,'']));
const env={...process.env,...blank,NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',
 APP_MODE:'demo',APP_URL:origin,AI_MODE:'off',APP_AI_APPROVED:'no',APP_AI_BUDGET_USD:'0',
 APP_PROMPT_LOGGING:'off',IDENTITY_POLICY:'production',PORTONE_APPROVED:'no',
 EEON_CATALOG:examples?'examples':'public',EEON_TEST_DB:'',EEON_REHEARSAL:label};
console.log('이어온 시연 · '+(examples?'합성 자료':'공개 자료')+' · AI 꺼짐 · '+origin+' · 저장 공간 '+label);
const app=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(port)],{env,stdio:smoke?'ignore':'inherit',windowsHide:true});
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>app.kill());
const exited=once(app,'exit');
if(smoke){
 try{
  let ready=false;
  for(let i=0;i<60;i++){
   if(app.exitCode!==null)break;
   const response=await fetch(origin+'/api/health',{signal:AbortSignal.timeout(750)}).catch(()=>null);
   if(response?.ok&&(await response.json()).data?.mode==='demo'){ready=true;break}
   await wait(200);
  }
  assert.ok(ready,'가상 서버 응답 없음');
  for(const [account,role,path] of [['A','student','home'],['M','mentor','mentor_activities'],['O','admin','admin/dashboard']]){
   const response=await fetch(origin+'/api/demo/session',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({account})});
   assert.equal(response.status,200);
   assert.equal((await response.json()).data.role,role);
   const cookie=response.headers.get('set-cookie').split(';')[0];
   const state=await fetch(origin+'/api/'+path,{headers:{cookie}});
   assert.equal(state.status,200);
   if(role==='mentor')assert.equal((await state.json()).data.items.length,1);
  }
  assert.ok(existsSync('artifacts/'+(examples?'':'public-')+'rehearsal-'+label+'.sqlite'));
  console.log('가상 학생·멘토·운영자 로그인과 데이터 조회 성공');
 }finally{if(app.exitCode===null)app.kill();await exited}
}else{
 const [code]=await exited;process.exitCode=code??0;
}
