import {DatabaseSync} from 'node:sqlite';
import {test,expect,type APIRequestContext} from '@playwright/test';
const id=(n:number)=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const record=(n:number)=>`/api/student_records/${id(n)}`;
const match=(n:number)=>`/api/matches/${id(n)}`;
const shared=(n=11,m=21)=>`${record(n)}?match_id=${id(m)}&purpose=lesson`;
const get=async(r:APIRequestContext,url:string)=>(await (await r.get(url)).json()).data;

test('01 다섯 브라우저 세션과 비공개 기록·승인·경합',async({browser,baseURL,page})=>{
  const contexts=await Promise.all([... 'ABMNO'].map(async account=>{
    const ctx=await browser.newContext({baseURL,extraHTTPHeaders:{Origin:baseURL!}});
    const p=await ctx.newPage();
    await p.goto('/');
    expect(await p.evaluate(async account=>(await fetch('/api/demo/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({account})})).status,account)).toBe(200);
    expect((await ctx.cookies()).some(c=>c.name==='eeon_demo'&&c.httpOnly)).toBe(true);
    return ctx;
  }));
  const [a,b,m,n,o]=contexts.map(c=>c.request);
  const post=(r:APIRequestContext,num:number,op:string)=>r.post(`${match(num)}/${op}`,{data:{}});
  await page.goto('/');
  await contexts[0].pages()[0].goto('/me');
  await expect(contexts[0].pages()[0].getByRole('heading',{name:'마이페이지'})).toBeVisible();
  expect((await page.request.get('/api/me')).status()).toBe(401);
  expect(await get(a,'/api/health')).toEqual({status:'ok',service:'eeon',mode:'demo'});
  expect((await a.patch('/api/me',{data:{role:'admin'}})).status()).toBe(403);
  expect((await get(a,'/api/me')).role).toBe('student');
  const before=await get(b,record(12));
  expect(before.goal).toBe('목표 2');
  expect((await a.get(record(12))).status()).toBe(404);
  expect((await a.patch(record(12),{data:{goal:'변경'}})).status()).toBe(404);
  expect(await get(b,record(12))).toEqual(before);
  expect((await a.patch(record(11),{data:{goal:'변경'},headers:{Origin:'https://invalid.example'}})).status()).toBe(403);
  expect((await get(a,match(23))).work).toEqual([expect.objectContaining({assignment_id:id(31),submission_id:id(32),feedback_id:id(33),score:90,activity_id:id(34)})]);
  expect((await get(o,match(23))).work).toEqual([]);
  expect((await b.get(match(21))).status()).toBe(404);
  expect((await m.get(shared())).status()).toBe(404);
  expect((await n.get(shared())).status()).toBe(404);
  const original=await get(a,match(21));
  const invalid=await post(o,21,'approve');
  expect(invalid.status()).toBe(409);
  expect((await invalid.json()).error.code).toBe('invalid_state');
  expect(await get(a,match(21))).toEqual(original);
  expect((await post(m,21,'accept')).status()).toBe(200);
  expect((await (await post(m,22,'accept')).json()).error.code).toBe('time_conflict');
  expect((await m.get(shared())).status()).toBe(404);
  const accepted=await get(a,match(21));
  expect((await post(a,21,'approve')).status()).toBe(403);
  expect((await post(m,21,'approve')).status()).toBe(403);
  expect(await get(a,match(21))).toEqual(accepted);
  expect(await get(o,match(21))).toMatchObject({lesson_id:null,status:'accepted',history:[{actor_id:id(3),previous:'requested',created_at:expect.stringMatching(/Z$/)}]});
  expect((await Promise.all([post(o,21,'approve'),post(o,21,'approve')])).map(r=>r.status()).sort()).toEqual([200,409]);
  expect((await get(a,match(21))).history).toHaveLength(2);
  expect(await get(m,shared())).toEqual({goal:'목표 1'});
  expect((await m.get(record(11))).status()).toBe(404);
  expect((await n.get(shared())).status()).toBe(404);
  expect((await m.get(shared().replace('lesson','marketing'))).status()).toBe(404);
  expect((await a.post('/api/auth/withdraw_consent',{data:{purpose:'share_goal',version:'v1'}})).status()).toBe(200);
  expect((await m.get(shared())).status()).toBe(404);
  expect((await a.post('/api/consents',{data:{purpose:'share_goal',version:'v1'}})).status()).toBe(200);
  expect(await get(m,shared())).toEqual({goal:'목표 1'});
  expect((await post(m,24,'accept')).status()).toBe(200);
  expect((await post(o,24,'approve')).status()).toBe(200);
  expect((await m.get(shared(12,24))).status()).toBe(404);
  expect((await post(a,21,'cancel')).status()).toBe(200);
  expect((await post(m,21,'complete')).status()).toBe(409);
  expect((await m.get(shared())).status()).toBe(404);
  await Promise.all(contexts.map(c=>c.close()));
});
test('01.19 재확인 시각이 한국 자정에 바뀌고 초기화로 가용시간이 되살아나지 않는다',async({page,baseURL})=>{
  const run=process.env.EEON_TEST_DB;
  if(!run||!/^[0-9a-f-]{36}$/.test(run))throw Error('격리 파일 없음');
  const sign=await page.request.post('/api/demo/session',{data:{account:'A'},headers:{Origin:baseURL!}});
  expect(sign.status()).toBe(200);
  const db=new DatabaseSync(`artifacts/test-${run}.sqlite`);
  const old=db.prepare('select age_recheck_at from accounts where user_id=?').get(id(1))!;
  const update=db.prepare('update accounts set age_recheck_at=? where user_id=?');
  const slot=db.prepare('select * from availability where mentor_id=?').get(id(3))!;
  try{
    db.prepare('delete from availability where mentor_id=?').run(id(3));
    for(const [utc,label] of [['2030-01-01T14:59:59+00:00','2030. 1. 1.'],['2030-01-01T15:00:00Z','2030. 1. 2.']]){
      update.run(utc,id(1));
      await page.goto('/me');
      await expect(page.locator('time')).toHaveAttribute('datetime',utc);
      await expect(page.locator('time')).toContainText(label);
    }
    expect(db.prepare('select 1 from availability where mentor_id=?').get(id(3))).toBeUndefined();
  }finally{
    update.run(old.age_recheck_at,id(1));
    db.prepare('insert or ignore into availability values(?,?,?)').run(id(3),slot.starts_at,slot.ends_at);
    db.close();
  }
});
