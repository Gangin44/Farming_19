import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync,readdirSync} from 'node:fs';
import {createServer} from 'node:net';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as sleep} from 'node:timers/promises';

const run=randomUUID();
const sentinel=`synthetic-${randomUUID()}`;
let logs='';
const file=`artifacts/test-${run}.sqlite`;
const record='/api/student_records/10000000-0000-4000-8000-000000000011';
let cookie='';
const inspect=()=>{
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    return ['profiles','availability','cases','matches'].map(table=>db.prepare(`select * from ${table} order by 1`).all());
  }finally{db.close()}
};

async function server(mode,work,missing=false){
  const probe=createServer();
  probe.listen(0,'127.0.0.1');await once(probe,'listening');
  const port=probe.address().port;
  await new Promise(resolve=>probe.close(resolve));
  const origin=`http://127.0.0.1:${port}`;
  const child=spawn(process.execPath,['node_modules/next/dist/bin/next',mode,'--hostname','127.0.0.1','--port',String(port),...(mode==='dev'?['--webpack']:[])],{
    env:{...process.env,NODE_ENV:mode==='dev'?'development':'production',NEXT_TELEMETRY_DISABLED:'1',APP_MODE:'demo',AI_MODE:'off',APP_AI_BUDGET_USD:'0',APP_PROMPT_LOGGING:'off',IDENTITY_POLICY:'production',PORTONE_APPROVED:'no',EEON_TEST_DB:run,APP_URL:missing?'':origin,
      NEXT_PUBLIC_SUPABASE_URL:'',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'',SUPABASE_SECRET_KEY:sentinel,APP_OPENROUTER_API_KEY:sentinel,LIVEKIT_API_SECRET:sentinel},
    stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',b=>logs+=b);child.stderr.on('data',b=>logs+=b);
  const exited=once(child,'exit');
  const request=(path,method='GET',data)=>fetch(origin+path,{method,headers:{origin,cookie,'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(30000)});
  try{
    for(let i=0;i<80;i++){
      if(child.exitCode!==null)throw Error('isolated server unavailable');
      const health=await request('/api/health').catch(()=>null);
      if(health){assert.equal(health.status,200);assert.deepEqual(await health.json(),{data:{status:'ok',service:'eeon',mode:'demo'}});break}
      await sleep(200);
    }
    await work(request);
  }finally{
    if(child.exitCode===null&&child.signalCode===null)child.kill();
    await exited;
  }
}
await server('dev',async request=>{
  assert.equal((await request('/')).status,200);
  console.log('dev / + health OK');
});
await server('start',async request=>{
  const r=await request('/api/me');assert.equal(r.status,503);
  assert.deepEqual(await r.json(),{error:{code:'unavailable',message:'APP_URL 설정이 필요합니다. .env.example을 참고해 서버 환경에 설정하세요.'}});
  console.log('missing APP_URL OK');
},true);
await server('start',async request=>{
  const r=await request('/api/demo/session','POST',{account:'A'});assert.equal(r.status,200);
  cookie=r.headers.get('set-cookie').split(';')[0];
  const first=inspect();assert.deepEqual(first.map(x=>x.length),[5,1,9,4]);
  // This fresh test file is the only database ever downgraded in the replay check.
  const replay=new DatabaseSync(file);
  try{replay.exec('pragma user_version=0')}finally{replay.close()}
  assert.equal((await request(record,'PATCH',{goal:'재시작 확인'})).status,200);
  const approval='/api/matches/10000000-0000-4000-8000-000000000021/approve';
  assert.equal((await request(approval,'POST',{})).status,403);
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    assert.equal(db.prepare('select count(*) as n from notifications').get().n,0);
    assert.equal(db.prepare('select count(*) as n from lessons').get().n,1);
    console.log('forbidden approval: notifications 0, lessons 1');
  }finally{db.close()}
  assert.deepEqual(inspect(),first);
  const replayed=new DatabaseSync(file,{readOnly:true});
  try{
    assert.equal(replayed.prepare('pragma user_version').get().user_version,10);
    assert.equal(replayed.prepare('select count(*) n from activity_reports').get().n,1);
    assert.equal(replayed.prepare('select count(*) n from payment_history').get().n,1);
  }finally{replayed.close()}
  console.log('repeat seed 5/1/9/4 OK');
  const studentCookie=cookie;
  cookie='';
  const mentor=await request('/api/demo/session','POST',{account:'M'});
  cookie=mentor.headers.get('set-cookie').split(';')[0];
  assert.equal((await request(approval.replace('/approve','/accept'),'POST',{})).status,200);
  const snapshot=()=>{
    const copy=new DatabaseSync(file,{readOnly:true});
    try{return ['matches','lessons','history','notifications'].map(t=>copy.prepare('select * from '+t+' order by rowid').all())}
    finally{copy.close()}
  };
  const accepted=snapshot();
  assert.deepEqual(accepted.map(t=>t.length),[4,1,1,2]);
  assert.equal((await request(approval,'POST',{})).status,403);
  cookie=studentCookie;
  assert.equal((await request(approval,'POST',{})).status,403);
  assert.deepEqual(snapshot(),accepted);
  console.log('accepted: A/M 403, matches/lessons/history/notifications unchanged 4/1/1/2');
});
await server('start',async request=>{
  assert.equal((await (await request(record)).json()).data.goal,'재시작 확인');
  console.log('production restart + persisted session and edit OK');
});
const unsafe=/SUPABASE_SECRET_KEY|APP_OPENROUTER_API_KEY|LIVEKIT_API_SECRET|sb_secret_|가상 성적|재시작 확인|eeon_demo=|node:sqlite/;
assert.ok(!logs.includes(sentinel)&&!unsafe.test(logs));
const scripts=readdirSync('.next/static',{recursive:true}).filter(p=>p.endsWith('.js'));
assert.ok(scripts.length);
for(const name of scripts){
  const js=readFileSync(`.next/static/${name}`,'utf8');
  assert.ok(!js.includes(sentinel)&&!unsafe.test(js));
}
console.log('server output and browser JS marker checks OK',scripts.length);