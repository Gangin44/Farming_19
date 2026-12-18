// Standalone in-memory SQL integration check. No database URL, network, or real users.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
const requireTest=createRequire(new URL('../artifacts/verify-preview-db/runner.cjs',import.meta.url));
const {PGlite}=requireTest('@electric-sql/pglite');
const {vector}=requireTest('@electric-sql/pglite-pgvector');
const {btree_gist}=requireTest('@electric-sql/pglite/contrib/btree_gist');
const db=new PGlite({extensions:{vector,btree_gist}});
const sql=path=>readFileSync(new URL('../supabase/'+path,import.meta.url),'utf8');
const ids=Array.from({length:6},()=>randomUUID());
let stage='setup';
const one=async(query,args=[])=>Object.values((await db.query(query,args)).rows[0])[0];
const header=token=>one("select set_config('request.headers',$1,false)",[JSON.stringify({'x-eeon-preview-key':token})]);
const actor=i=>one("select set_config('request.jwt.claim.sub',$1,false)",[ids[i]]);
const ready=()=>one('select public.preview_mock_ready()');
const account=()=>one('select public.my_account()');
const diagnose=async selected=>{
  let i=0;
  const checks=sql('preview-five-diagnose.sql').replace(/null::uuid/g,()=>'$'+(++i)+'::uuid');
  const result=await db.query(checks,selected);
  return result.rows.map(row=>row.result);
};
const mock=band=>one("select public.preview_mock_identity($1,now()+interval '1 day')",[band]);
const setup=async n=>{
  let i=0;
  const src=sql('preview-only.sql').replace(/uuid:=null/g,()=>i<n?"uuid:='"+ids[i++]+"'":'uuid:=null');
  await db.exec(src);
};
const configure=async()=>{
  const rows=(await db.exec(sql('preview-mock.sql'))).flatMap(r=>r.rows);
  const token=rows.find(row=>row.PREVIEW_MOCK_KEY)?.PREVIEW_MOCK_KEY;
  assert.ok(/^[0-9a-f]{64}$/.test(token));
  return token;
};
try{
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key,email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to authenticated,service_role;
    create schema storage;
    create table storage.buckets(id text,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text);
    alter table storage.objects enable row level security;
    begin;`);
  const steps=[...sql('review-10.sql').matchAll(/^\\ir migrations\/(\S+)$/gm)];
  assert.equal(steps.length,16);
  for(const [,name] of steps){stage=name;await db.exec(sql('migrations/'+name))}
  await db.exec('commit');
  stage='isolated fixture setup';
  for(const uid of ids.slice(0,4))await db.query('insert into auth.users values ($1,now())',[uid]);
  await db.query('insert into auth.users values ($1,null)',[ids[4]]);
  assert.deepEqual(await diagnose([null,ids[1],ids[1],ids[5],ids[4]]),
    ['UID_MISSING','UID_DUPLICATE','UID_DUPLICATE','AUTH_NOT_FOUND','EMAIL_UNCONFIRMED','0','0','0']);
  await db.exec('update auth.users set email_confirmed_at=now()');
  await db.query('insert into auth.users values ($1,now())',[ids[5]]);
  await db.query("insert into public.profiles(user_id,role) values ($1,'student'),($2,'student')",[ids[0],ids[5]]);
  assert.deepEqual(await diagnose(ids.slice(0,5)),['PRODUCTION_PROFILE','OK_NEW','OK_NEW','OK_NEW','OK_NEW','1','2','0']);
  await assert.rejects(()=>setup(5),/isolated project/);
  await db.exec('rollback');
  assert.equal(await one("select count(*)::int from public.profiles where environment='production'"),2);
  await db.exec('delete from public.profiles');
  await assert.rejects(configure,/preview-only/);
  await db.exec('rollback');
  await setup(3);
  await assert.rejects(()=>db.exec(sql('preview-only.sql')),/confirmed invitations/);
  await db.exec('rollback');
  await setup(5);
  await setup(5);
  assert.deepEqual(await diagnose(ids.slice(0,5)),[...Array(5).fill('OK_EXISTING'),'0','0','0']);
  assert.equal((await db.query(sql('preview-five-check.sql'))).rows[0].has_0016,true);
  const first=await configure();
  const key=await configure();
  assert.notEqual(first,key);
  stage='identity scope';
  await db.exec("set role authenticated; set eeon.isolated_test='on'");
  await actor(0);
  assert.equal(await ready(),false);
  await assert.rejects(()=>mock('14plus'),/forbidden/);
  await header(first);
  assert.equal(await ready(),false);
  await header(key);
  assert.equal(await ready(),true);
  await db.exec("set eeon.isolated_test='off'");
  assert.equal(await ready(),false);
  await db.exec("set eeon.isolated_test='on'");
  await actor(5);
  assert.equal(await ready(),false);
  await assert.rejects(()=>mock('14plus'),/forbidden/);
  await actor(2);
  await assert.rejects(()=>mock('14plus'),/forbidden/);
  await actor(0);
  await assert.rejects(()=>one('select key_hash from eeon_internal.preview_mock_config'),/permission denied/);
  assert.equal((await account()).method,null);
  await assert.rejects(()=>mock('unknown'),/invalid_input/);
  await mock('under14');
  await db.exec("select public.member_consent('consents','profile')");
  assert.deepEqual((await account()).allowed,[]);
  await mock('14plus');
  assert.deepEqual((await account()).allowed,['profile']);
  const profile={grade:'고1',region:'서울',interests:'코딩',achievement:'기초',goal:'개발',needs:''};
  await one('select public.save_member($1::jsonb)',[JSON.stringify(profile)]);
  assert.deepEqual((await account()).profile,profile);
  await header('');
  assert.equal((await account()).profile,null);
  assert.equal((await account()).method,null);
  await header(key);
  await db.exec("select public.member_consent('withdraw_consent','profile')");
  assert.equal((await account()).profile,null);
  stage='five accounts';
  await db.exec('reset role');
  await db.exec(sql('preview-mock-five.sql'));
  await db.exec(sql('preview-mock-five.sql'));
  assert.equal(await one('select count(*)::int from public.identity_checks'),0);
  assert.equal(await one("select count(*)::int from public.mentor_profiles where verification_status='pending'"),2);
  await db.exec('set role authenticated');
  for(const [i,role] of ['student','mentor','admin','student','mentor'].entries()){
    await actor(i);
    const me=await account();
    assert.equal(me.method,'demo_mock');
    assert.equal(me.role,role);
    assert.deepEqual(me.allowed,[]);
  }
  stage='provider fallback and disable';
  await db.exec('reset role');
  await db.query("update eeon_internal.preview_mock_checks set checked_at=now()-interval '2 days',expires_at=now()-interval '1 day' where user_id=$1",[ids[4]]);
  assert.equal((await account()).method,null);
  await db.exec(sql('preview-mock-five.sql'));
  await one("select public.attest_identity($1,'fixture','provider_test','14plus',now()+interval '1 day')",[ids[4]]);
  assert.equal((await account()).method,'demo_mock');
  await header('');
  assert.equal((await account()).method,'provider_test');
  await header(key);
  await db.exec(sql('preview-mock-disable.sql'));
  assert.equal(await ready(),false);
  assert.equal((await account()).method,'provider_test');
  console.log('OK · 16 migrations · SQL isolation, key rotation, age, consent, profile, 2+2+1 roles, PortOne fallback, disable');
}catch(e){
  // Do not print SQL text, request headers or keys.
  console.error(stage,e.code??'error',e.message.replace(/[a-f0-9]{64}/gi,'[redacted]').slice(0,160),e.position??'');
  process.exitCode=1;
}finally{await db.close()}
