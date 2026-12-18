// Read-only PostgREST check run by the operator in the isolated project, not on Vercel.
import {createClient} from '@supabase/supabase-js';

const {APP_MODE,ISOLATED_TEST,IDENTITY_POLICY,TEST_SUPABASE_URL,NEXT_PUBLIC_SUPABASE_URL:url,
  SUPABASE_SECRET_KEY:key,VERCEL}=process.env;
if(VERCEL||APP_MODE!=='live'||IDENTITY_POLICY!=='test_only'||ISOLATED_TEST!=='confirmed'||
   !url||url!==TEST_SUPABASE_URL||!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url)||!key){
  console.error('격리 시험 프로젝트 설정 필요');process.exitCode=1;
}else{
  try{
    const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data,error}=await db.rpc('preview_session_ready').abortSignal(AbortSignal.timeout(10000));
    if(error||data!==true)throw Error();
    console.log('service_role: eeon.isolated_test=on · 사용자 세션은 앱 로그인에서 별도 검사');
  }catch{
    console.error('service_role API 세션 미확인: 프로젝트, 역할 설정, PostgREST reload 확인');process.exitCode=1;
  }
}