import {afterEach,expect,it,vi} from 'vitest';
import {config} from '../../src/server/config';
import {live} from '../../src/server/live';
import {client} from '../../src/server/live-auth';
import {mockAge} from '../../src/server/preview';
import {portone} from '../../src/server/portone';
import {classroom,closeRoom} from '../../src/server/classroom';

vi.mock('server-only',()=>({}));
vi.mock('../../src/server/live-auth',()=>({client:vi.fn()}));
afterEach(()=>{vi.unstubAllEnvs();vi.restoreAllMocks()});
const origin='https://preview.example.invalid',endpoint='https://db.example.invalid';
const key='1'.repeat(64);
function settings(patch={}){
  const base={VERCEL:'1',VERCEL_ENV:'preview',VERCEL_TARGET_ENV:'preview',APP_MODE:'live',APP_URL:origin,
    IDENTITY_POLICY:'test_only',ISOLATED_TEST:'confirmed',PREVIEW_MOCK_IDENTITY:'on',PREVIEW_MOCK_KEY:key,
    LIVEKIT_URL:'wss://livekit.example.invalid',TEST_LIVEKIT_URL:'wss://livekit.example.invalid',
    TEST_SUPABASE_URL:endpoint,NEXT_PUBLIC_SUPABASE_URL:endpoint,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture'};
  for(const [name,value] of Object.entries({...base,...patch}))vi.stubEnv(name,value);
  return config(new Request(origin+'/api/auth/verify_identity',{method:'POST',headers:{origin}}));
}
function fixture({session=true,allowed=true,role='student',ready=true,isolated=true}={}){
  const id=crypto.randomUUID(),me={user_id:id,role};
  const query={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),maybeSingle:async()=>({data:allowed?me:null})};
  const proof=vi.fn();
  const rpc=vi.fn((name)=>{
    if(name==='preview_session_ready')return Promise.resolve({data:isolated});
    const data={preview_mock_ready:ready,preview_mock_identity:true,my_account:{...me,method:'demo_mock'}}[name];
    return {setHeader(header,value){proof(header,value);return {data}}};
  });
  client.mockResolvedValue({auth:{getUser:async()=>({data:{user:session?{id}:null}})},from:()=>query,rpc});
  return {rpc,query,proof};
}
it('명시적 Preview에서만 모의 인증을 열고 서버 키는 설정 결과에 노출하지 않는다',()=>{
  const active=settings();
  expect(active.previewMock).toBe(true);
  expect(JSON.stringify(active)).not.toContain(key);
  for(const patch of [{VERCEL:undefined},{VERCEL_ENV:'development'},{VERCEL_TARGET_ENV:'staging'},
    {IDENTITY_POLICY:'production'},{PREVIEW_MOCK_IDENTITY:'off'},{PREVIEW_MOCK_IDENTITY:undefined},
    {VERCEL_ENV:'production',IDENTITY_POLICY:'production'}])expect(settings(patch).previewMock).toBe(false);
  for(const patch of [{ISOLATED_TEST:''},{VERCEL_ENV:'production'},{TEST_SUPABASE_URL:endpoint+'/'},
    {TEST_LIVEKIT_URL:''},{PREVIEW_MOCK_KEY:''},{PREVIEW_MOCK_KEY:'short'}])expect(()=>settings(patch)).toThrow();
});
it('인증된 초대 계정의 RPC만 사용하며 날짜와 역할을 DB 인자로 전달하지 않는다',async()=>{
  const {query,rpc,proof}=fixture();
  const store=await live(settings());
  expect(query.eq.mock.calls.slice(1)).toEqual([['environment','test_only'],['test_allowed',true]]);
  expect(await store.account.identify({action:'mock',birth:'2010-01-01'})).toEqual({verified:true,method:'demo_mock'});
  const [name,args]=rpc.mock.calls.at(-1);
  expect(name).toBe('preview_mock_identity');
  expect(args).toEqual({band:'14plus',expiry:expect.any(String)});
  const account=await store.account.read();
  expect(account.previewMock).toBe(true);
  expect(JSON.stringify(account)).not.toContain(key);
  expect(proof).toHaveBeenCalledTimes(3);
  expect(proof).toHaveBeenCalledWith('x-eeon-preview-key',key);
  for(const input of [{birth:'2010-01-01'},{action:'start'},{action:'mock',birth:'2010-01-01',role:'admin'},
    {action:'mock',birth:'2010-01-01',uid:crypto.randomUUID()},{action:'mock',birth:'3000-01-01'}]){
    await expect(store.account.identify(input)).rejects.toThrow();
  }
  expect(rpc.mock.calls.filter(([fn])=>fn==='preview_mock_identity')).toHaveLength(1);
});
it('로그아웃, 비초대, 격리 해제, SQL 키 불일치와 관리자 임의 인증 차단',async()=>{
  for(const opts of [{session:false},{allowed:false},{isolated:false},{ready:false}]){
    const {rpc}=fixture(opts);
    await expect(live(settings())).rejects.toThrow();
    expect(rpc.mock.calls.some(([fn])=>fn==='preview_mock_identity')).toBe(false);
  }
  fixture({role:'admin'});
  const store=await live(settings());
  await expect(store.account.identify({action:'mock',birth:'2000-01-01'})).rejects.toMatchObject({code:'forbidden'});
});
it('만 14세 생일 또는 7일 중 먼저 도래하는 시각에 만료',()=>{
  const now=new Date('2030-01-01T14:00:00Z');
  expect(mockAge({action:'mock',birth:'2016-01-02'},now)).toEqual({band:'under14',expiry:'2030-01-01T15:00:00.000Z'});
  expect(mockAge({action:'mock',birth:'2016-01-01'},now)).toEqual({band:'14plus',expiry:'2030-01-08T14:00:00.000Z'});
});
it('포트원은 자동 대체하지 않고 Preview 설정 누락 시 변수명만 표시한다',async()=>{
  const active=settings();
  await expect(portone(active,'fixture',{action:'start'})).rejects.toMatchObject({code:'forbidden'});
  const provider=settings({PREVIEW_MOCK_IDENTITY:'off',PORTONE_STORE_ID:'fixture-store',PORTONE_CHANNEL_KEY:'fixture-channel',
    PORTONE_API_SECRET:'fixture-only',SUPABASE_SECRET_KEY:'',PORTONE_APPROVED:'no'});
  await expect(portone(provider,'fixture',{action:'start'})).rejects.toThrow(/SUPABASE_SECRET_KEY, PORTONE_APPROVED/);
  const prod=settings({IDENTITY_POLICY:'production',VERCEL_ENV:'production',PORTONE_APPROVED:'no'});
  await expect(portone(prod,'fixture',{action:'start'})).rejects.toThrow('운영자에게 문의');
});
it('모의 수업에도 입장 심사를 적용하고 LiveKit 토큰은 발급하지 않는다',async()=>{
  const lid=crypto.randomUUID(),input=new Request(origin,{method:'POST'});
  const store={me:{role:'student',user_id:crypto.randomUUID()},rpc:vi.fn().mockResolvedValueOnce({ready:false}).mockResolvedValueOnce({ready:true})};
  const invoke=()=>classroom(store,settings(),input,['lessons',lid,'token'],{});
  await expect(invoke()).rejects.toMatchObject({code:'forbidden'});
  expect(await invoke()).toEqual({demo:true,recording:false});
  expect(store.rpc).toHaveBeenCalledWith('lesson_action',{cmd:{op:'token',lid,policy:'test_only'}});
  expect(await closeRoom(settings(),lid)).toBe(true);
});
