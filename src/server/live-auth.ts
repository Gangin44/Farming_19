import 'server-only';
import {createServerClient} from '@supabase/ssr';
import {cookies} from 'next/headers';
import {z} from 'zod';
import {credentials,email,signup,password,publicRole} from '@/lib/account';
import {validRecovery} from './recovery';
import {requirePreview} from './preview';
import {Failure} from '@/lib/contracts';
import type {LiveSettings} from './config';

export async function client(settings:LiveSettings){
  const jar=await cookies();
  return createServerClient(settings.endpoint,settings.key,{cookies:{getAll:()=>jar.getAll(),setAll:items=>{
    for(const {name,value,options} of items)jar.set(name,value,{...options,httpOnly:true,sameSite:'lax',secure:settings.origin.startsWith('https:')});
  }}});
}
export async function liveAuth(settings:LiveSettings,op:string,body:unknown){
  if(settings.policy==='test_only'&&['signup','enroll'].includes(op))throw new Failure('forbidden');
  const db=await client(settings);
  const jar=await cookies();
  const callback=settings.origin+'/auth/callback';
  if(op==='oauth'){
    const {data,error}=await db.auth.signInWithOAuth({provider:'google',options:{redirectTo:callback,skipBrowserRedirect:true}});
    if(error||!data.url)throw new Failure('unavailable');
    return {url:data.url};
  }
  if(op==='logout'){
    if((await db.auth.signOut({scope:'local'})).error)throw new Failure('unavailable');
    jar.delete('eeon_recovery');jar.delete('eeon_check');return {};
  }
  if(op==='find_id'||op==='reset_password'){
    const data=z.strictObject({email}).parse(body);
    if(op==='reset_password'&&!process.env.SUPABASE_SECRET_KEY)throw new Failure('unavailable');
    const result=op==='find_id'?await db.auth.signInWithOtp({email:data.email,options:{shouldCreateUser:false,emailRedirectTo:callback+'?flow=find'}}):await db.auth.resetPasswordForEmail(data.email,{redirectTo:callback+'?flow=reset'});
    if(result.error&&result.error.status!==400&&result.error.status!==422)throw new Failure('unavailable');
    return {mail:true};
  }
  if(op==='change_password'){
    const input=z.strictObject({current_password:password,password}).parse(body);
    const {data:{user}}=await db.auth.getUser();
    if(!user?.email)throw new Failure('forbidden');
    if((await db.auth.updateUser(input)).error)throw new Failure('forbidden','현재 비밀번호를 확인해 주세요.');
    await db.auth.signOut({scope:'others'});return {changed:true};
  }
  if(op==='update_password'){
    const input=z.strictObject({password}).parse(body);
    const {data:{session}}=await db.auth.getSession();
    if(!session)throw new Failure('forbidden');
    const {data:{user}}=await db.auth.getUser(session.access_token);
    if(!user||!validRecovery(jar.get('eeon_recovery')?.value,user.id,session.access_token,process.env.SUPABASE_SECRET_KEY))throw new Failure('forbidden');
    if((await db.auth.updateUser(input)).error)throw new Failure('invalid_input');
    jar.delete('eeon_recovery');await db.auth.signOut();return {};
  }
  if(op==='signup'){
    const input=signup.parse(body);
    const {data,error}=await db.auth.signUp({email:input.email,password:input.password,options:{emailRedirectTo:callback}});
    if(error)throw new Failure('invalid_input');
    if(!data.session)return {mail:true};
  }else if(op==='login'){
    if((await db.auth.signInWithPassword(credentials.parse(body))).error)throw new Failure('unauthenticated');
  }
  const {data:{user}}=await db.auth.getUser();
  if(!user)throw new Failure('unauthenticated');
  if(settings.policy==='test_only'){
    try{await requirePreview(db)}catch(e){await db.auth.signOut({scope:'local'});throw e}
  }
  if(op==='signup'||op==='enroll'){
    const input=op==='signup'?signup.parse(body):z.strictObject({role:publicRole,version:z.literal('v1'),terms:z.literal(true)}).parse(body);
    if(settings.policy!=='production'||(await db.rpc('register_member',{kind:input.role})).error)throw new Failure('forbidden');
  }
  const {data,error}=await db.from('profiles').select('role').eq('user_id',user.id).eq('environment',settings.policy).maybeSingle();
  if(error)throw new Failure('unavailable');
  return data??{enroll:true};
}