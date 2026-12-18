import 'server-only';
import {createClient} from '@supabase/supabase-js';
import {createHmac} from 'node:crypto';
import {cookies} from 'next/headers';
import {z} from 'zod';
import {Failure} from '../lib/contracts';
import {ageCheck} from '../lib/account';
import {requirePreview} from './preview';
import type {LiveSettings} from './config';

export function compareIdentity(payload:unknown,id:string,user:string,key:string,test:boolean,issued:number,now:Date){
  const parsed=z.object({status:z.literal('VERIFIED'),id:z.literal(id),channel:z.object({key:z.literal(key),type:z.literal(test?'TEST':'LIVE')}),
    verifiedCustomer:z.object({id:z.literal(user),birthDate:z.iso.date()}),verifiedAt:z.iso.datetime({offset:true})}).safeParse(payload);
  if(!parsed.success)throw new Failure('forbidden');
  const verified=Date.parse(parsed.data.verifiedAt);
  const age=ageCheck(parsed.data.verifiedCustomer.birthDate,now);
  if(!age.age_recheck_at||verified<issued-1000||verified>+now||+now-issued>600000)throw new Failure('forbidden');
  return {...age,method:test?'provider_test':'provider_live'};
}
export async function portone(settings:LiveSettings,user:string,input:unknown){
  const {PORTONE_CHANNEL_KEY:channelKey,PORTONE_STORE_ID:storeId,PORTONE_API_SECRET:secret,SUPABASE_SECRET_KEY:writer}=process.env;
  if(settings.previewMock)throw new Failure('forbidden');
  const approved=process.env.PORTONE_APPROVED==='yes';
  if(!channelKey||!storeId||!secret||!writer||!approved||!settings.origin.startsWith('https:')){
    const missing=[!channelKey&&'PORTONE_CHANNEL_KEY',!storeId&&'PORTONE_STORE_ID',!secret&&'PORTONE_API_SECRET',
      !writer&&'SUPABASE_SECRET_KEY',!approved&&'PORTONE_APPROVED',!settings.origin.startsWith('https:')&&'APP_URL'].filter(Boolean);
    throw new Failure('unavailable',process.env.VERCEL_ENV==='preview'
      ?'인증을 시작할 수 없어요. Preview 설정을 확인해 주세요. ('+missing.join(', ')+')'
      :'휴대폰 인증을 시작할 수 없어요. 운영자에게 문의해 주세요.');
  }
  const jar=await cookies();
  const {action}=z.strictObject({action:z.enum(['start','finish','cancel'])}).parse(input);
  const sign=(value:string)=>createHmac('sha256',secret).update(`${user}:${settings.policy}:${value}`).digest('hex');
  if(action==='start'){
    const id=crypto.randomUUID(),value=`${id}.${Date.now()}`;
    jar.set('eeon_check',`${value}.${sign(value)}`,{secure:true,httpOnly:true,sameSite:'lax',maxAge:600,path:'/'});
    return {storeId,channelKey,identityVerificationId:id,customer:{customerId:user},redirectUrl:settings.origin+'/identity-return'};
  }
  const [id,issued,mac]=(jar.get('eeon_check')?.value??'').split('.');
  jar.delete('eeon_check');
  if(action==='cancel')return {};
  if(!mac||mac!==sign(`${id}.${issued}`)||Date.now()-Number(issued)>600000)throw new Failure('forbidden');
  const response=await fetch(`https://api.portone.io/identity-verifications/${encodeURIComponent(id)}?storeId=${encodeURIComponent(storeId)}`,{
    headers:{Authorization:`PortOne ${secret}`},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Failure('unavailable');
  const checked=compareIdentity(await response.json(),id,user,channelKey,settings.policy==='test_only',Number(issued),new Date());
  // Only this server-attested write receives a privileged client, never the user's cookie.
  const privileged=createClient(settings.endpoint,writer,{auth:{persistSession:false,autoRefreshToken:false}});
  if(settings.policy==='test_only')await requirePreview(privileged);
  const {error}=await privileged.rpc('attest_identity',{uid:user,ref:id,method:checked.method,band:checked.age_band,expiry:checked.age_recheck_at});
  if(error)throw new Failure('invalid_state');
  return {verified:true};
}
