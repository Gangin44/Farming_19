import 'server-only';
import {Failure} from '../lib/contracts';

function required(name:string){
  const value=process.env[name]?.trim();
  if(!value) throw new Failure('unavailable',`${name} 설정이 필요합니다. .env.example을 참고해 서버 환경에 설정하세요.`);
  return value;
}
export function config(req:Request){
  const mode=required('APP_MODE');
  if(mode!=='demo'&&new URL(req.url).pathname==='/api/demo/session')throw new Failure('not_found');
  const rawUrl=required('APP_URL');
  if(!URL.canParse(rawUrl))throw new Failure('unavailable','APP_URL에 전체 주소를 입력해 주세요.');
  const url=new URL(rawUrl);
  if(process.env.VERCEL&&url.protocol!=='https:')throw new Failure('unavailable');
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw new Failure('unavailable');
  const origin = req.headers.get('origin');
  const allowedOrigins = new Set([url.origin]);
  if (process.env.VERCEL_ENV === 'preview') {
    for (const host of [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]) {
      if (host) allowedOrigins.add(`https://${host}`);
    }
  }
  if (req.method !== 'GET' && (!origin || !allowedOrigins.has(origin))) throw new Failure('forbidden');
  if(mode==='demo'){
    if(process.env.VERCEL || !['localhost','127.0.0.1','[::1]'].includes(url.hostname) || req.headers.get('host')!==url.host || required('AI_MODE')!=='off') throw new Failure('forbidden');
    return {mode} as const;
  }
  const policy=process.env.IDENTITY_POLICY??'production';
  if(mode!=='live'||(policy!=='production'&&policy!=='test_only'))throw new Failure('unavailable');
  if(policy==='test_only'&&(process.env.VERCEL_ENV==='production'||process.env.ISOLATED_TEST!=='confirmed'||!process.env.TEST_SUPABASE_URL||!process.env.TEST_LIVEKIT_URL||process.env.TEST_SUPABASE_URL!==process.env.NEXT_PUBLIC_SUPABASE_URL||process.env.TEST_LIVEKIT_URL!==process.env.LIVEKIT_URL))throw new Failure('unavailable');
  const endpoint=required('NEXT_PUBLIC_SUPABASE_URL');
  const key=required('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
  if(!/^sb_publishable_[\w-]+$/.test(key)||!URL.canParse(endpoint)||new URL(endpoint).protocol!=='https:') throw new Failure('unavailable');
  const previewMock=process.env.PREVIEW_MOCK_IDENTITY==='on'&&policy==='test_only'&&
    process.env.VERCEL==='1'&&process.env.VERCEL_ENV==='preview'&&
    (process.env.VERCEL_TARGET_ENV??'preview')==='preview';
  if(previewMock&&!/^[a-f0-9]{64}$/.test(process.env.PREVIEW_MOCK_KEY??'')){
    throw new Failure('unavailable','Preview 모의 인증용 서버 키를 확인해 주세요.');
  }
  return {mode,endpoint,key,policy,origin:url.origin,previewMock} as const;
}
export type LiveSettings=Extract<ReturnType<typeof config>,{mode:'live'}>;
