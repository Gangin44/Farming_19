import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import {z} from 'zod';
import {ageCheck} from '@/lib/account';
import {Failure} from '@/lib/contracts';

// Probe PostgREST itself, not the SQL editor or an app-provided flag.
export async function requirePreview(db:SupabaseClient){
  const {data,error}=await db.rpc('preview_session_ready');
  if(error||data!==true)throw new Failure('unavailable','격리 시험 계정과 API 세션 설정을 확인하세요.');
}

// The client supplies only a fictional date. Do not persist it or send it to PostgREST.
export function mockAge(input:unknown,now=new Date()){
  const {birth}=z.strictObject({action:z.literal('mock'),birth:z.iso.date()}).parse(input);
  const age=ageCheck(birth,now);
  if(!age.age_recheck_at)throw new Failure('invalid_input');
  return {band:age.age_band,expiry:new Date(Math.min(Date.parse(age.age_recheck_at),+now+7*86400000)).toISOString()};
}
