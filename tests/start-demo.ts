import type {FullConfig} from '@playwright/test';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {setTimeout as sleep} from 'node:timers/promises';

// Own the Node child directly. Avoid stopping a shell process tree or sharing a developer's server.
export default async function startDemo(config:FullConfig){
  const url=new URL(config.projects[0].use.baseURL!);
  if(url.hostname!=='127.0.0.1')throw Error('시험은 로컬에서만 실행하세요.');
  const check=createServer();
  check.listen(Number(url.port),url.hostname);
  await once(check,'listening');
  await new Promise<void>(resolve=>check.close(()=>resolve()));
  const run=randomUUID();
  const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname',url.hostname,'--port',url.port],{
    windowsHide:true,stdio:'ignore',
    env:{...process.env,EEON_CATALOG:config.metadata.catalog==='public'?'public':'examples',APP_URL:url.origin,APP_MODE:'demo',AI_MODE:'off',APP_AI_BUDGET_USD:'0',APP_AI_APPROVED:'no',
      EEON_TEST_DB:run,NEXT_TELEMETRY_DISABLED:'1',IDENTITY_POLICY:'production',APP_OPENROUTER_API_KEY:'',
      NEXT_PUBLIC_SUPABASE_URL:'',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'',SUPABASE_SECRET_KEY:'',
      LIVEKIT_API_SECRET:'',LIVEKIT_API_KEY:'',LIVEKIT_URL:'',PORTONE_STORE_ID:'',PORTONE_CHANNEL_KEY:'',PORTONE_API_SECRET:'',
      PORTONE_APPROVED:'no',CAREERNET_API_KEY:'',DATA_GO_KR_SERVICE_KEY:'',APP_PROMPT_LOGGING:'off'}
  });
  const exited=once(server,'exit');
  async function stop(){
    if(server.exitCode===null&&server.signalCode===null)server.kill();
    await exited;
  }
  try{
    for(let i=0;i<100;i++){
      if(server.exitCode!==null)throw Error('시험 서버를 시작하지 못했어요.');
      // A cold start may send headers just before the timeout aborts the body.
      const health=await fetch(url.origin+'/api/health',{signal:AbortSignal.timeout(2000)})
        .then(response=>response.ok?response.json():null).catch(()=>null);
      if(health?.data?.mode==='demo'){
        process.env.EEON_TEST_DB=run;
        return stop;
      }
      await sleep(150);
    }
    throw Error('시험 서버 응답 시간 초과');
  }catch(e){await stop();throw e}
}
