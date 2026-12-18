import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import {Failure} from '@/lib/contracts';

// Probe PostgREST itself, not the SQL editor or an app-provided flag.
export async function requirePreview(db:SupabaseClient){
  const {data,error}=await db.rpc('preview_session_ready');
  if(error||data!==true)throw new Failure('unavailable','격리 시험 계정과 API 세션 설정을 확인하세요.');
}