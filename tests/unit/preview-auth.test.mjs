import {it,expect,vi} from 'vitest';
import {createServerClient} from '@supabase/ssr';
import {liveAuth} from '../../src/server/live-auth';
import {GET} from '../../src/app/auth/callback/route';
vi.mock('server-only',()=>({}));
vi.mock('next/headers',()=>({cookies:async()=>({})}));
vi.mock('@supabase/ssr',()=>({createServerClient:vi.fn()}));

it('초대 전용 이메일·Google PKCE 세션과 플래그 누락 거부 (모의)',async()=>{
  const origin='https://preview.example.invalid',endpoint='https://db.example.invalid';
  const settings={mode:'live',policy:'test_only',origin,endpoint,key:'sb_publishable_fixture'};
  const auth={signInWithPassword:vi.fn(async()=>({error:null})),getUser:async()=>({data:{user:{id:crypto.randomUUID()}}}),
    signInWithOAuth:vi.fn(async()=>({data:{url:endpoint+'/authorize'}})),exchangeCodeForSession:vi.fn(async()=>({data:{}})),signOut:vi.fn()};
  const query={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),maybeSingle:async()=>({data:{role:'student'}})};
  const rpc=vi.fn(async()=>({data:true}));
  createServerClient.mockReturnValue({auth,rpc,from:()=>query});
  const input={email:'test@example.invalid',password:'fixture-only-123'};
  try{
    for(const [k,v] of Object.entries({APP_MODE:'live',APP_URL:origin,IDENTITY_POLICY:'test_only',ISOLATED_TEST:'confirmed',
      TEST_SUPABASE_URL:endpoint,NEXT_PUBLIC_SUPABASE_URL:endpoint,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:settings.key,
      TEST_LIVEKIT_URL:'wss://rtc.example.invalid',LIVEKIT_URL:'wss://rtc.example.invalid',VERCEL_ENV:'preview'}))vi.stubEnv(k,v);
    await expect(liveAuth(settings,'signup',input)).rejects.toThrow();
    expect(await liveAuth(settings,'login',input)).toEqual({role:'student'});
    expect(auth.signInWithPassword).toHaveBeenCalledWith(input);
    await liveAuth(settings,'oauth',{});
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({provider:'google',options:{redirectTo:origin+'/auth/callback',skipBrowserRedirect:true}});
    const callback=()=>GET(new Request(origin+'/auth/callback?code=fixture'));
    expect((await callback()).headers.get('location')).toBe(origin+'/home?welcome=1');
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('fixture');
    expect(rpc).toHaveBeenCalledWith('preview_session_ready');
    rpc.mockResolvedValue({data:false});
    expect((await callback()).headers.get('location')).toBe(origin+'/login?error=auth');
    await expect(liveAuth(settings,'login',input)).rejects.toThrow();
    expect(auth.signOut).toHaveBeenCalledTimes(2);
  }finally{vi.unstubAllEnvs()}
});