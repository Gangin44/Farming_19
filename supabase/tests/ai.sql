-- psql only. Synthetic, local, disposable Supabase project only. No provider calls.
\set ON_ERROR_STOP on
begin;
set local eeon.isolated_test='on';
insert into auth.users(id) values ('40000000-0000-4000-8000-000000000001'),('40000000-0000-4000-8000-000000000002');
insert into public.profiles(user_id,role,age_band,age_checked_at,age_recheck_at,environment,test_allowed)
values ('40000000-0000-4000-8000-000000000001','student','14plus',now(),now()+interval '1 day','test_only',true),
 ('40000000-0000-4000-8000-000000000002','admin','14plus',now(),now()+interval '1 day','test_only',true);
insert into public.consents(user_id,purpose,version) values ('40000000-0000-4000-8000-000000000001','profile','v1');
insert into public.identity_checks(user_id,environment,verification_method,status,verified_at,expires_at,provider_ref)
 values('40000000-0000-4000-8000-000000000001','test_only','provider_test','verified',now(),now()+interval '1 day','ai-test');
insert into public.ai_budgets(budget_id,team,period,limit_usd) values('40000000-0000-4000-8000-000000000003','fixture','04',1);
insert into public.sources(source_id,agency,url,terms,collected_at,version,dataset_id,external_id,source_mode,digest,snapshot)
 values('40000000-0000-4000-8000-000000000004','fixture','https://test.invalid/','test',now(),'v1','fixture','fixture','file','one',
 '{"title":"수학","embedding_allowed":true,"review":false}');
insert into public.opportunities(opportunity_id,source_id,title,kind,target,region,opens_at,closes_at,apply_url,review_required,payload)
values ('40000000-0000-4000-8000-000000000005','40000000-0000-4000-8000-000000000004','수학','교육비',
 '{"min":"10","max":"12","eligibility":"고등학생"}','가상시',now()-interval '1 hour',now()+interval '1 hour','https://test.invalid/apply',
 false,'{"audience":"youth","opportunity_id":"40000000-0000-4000-8000-000000000005"}');

set local role authenticated;
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000002';
do $$declare d uuid;v text:='['||repeat('0,',1535)||'1]';h text:=encode(sha256(convert_to('수학','UTF8')),'hex');
begin
 select (j->>'document_id')::uuid into strict d from jsonb_array_elements(public.ai_documents(0)) j where j->>'body'='수학';
 if public.ai_link_chunk(d,'v1',0,'openai/text-embedding-3-small',1536,h,null,'수학') then raise exception 'unexpected cache';end if;
 if not public.ai_link_chunk(d,'v1',0,'openai/text-embedding-3-small',1536,h,v,'수학') then raise exception 'link';end if;
 if not public.ai_link_chunk(d,'v1',0,'openai/text-embedding-3-small',1536,h,null,'수학') then raise exception 'reuse';end if;
end$$;
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000001';
do $$declare src uuid:='40000000-0000-4000-8000-000000000004';v text:='['||repeat('0,',1535)||'1]';
 m text:='openai/text-embedding-3-small';rid uuid:=gen_random_uuid();items jsonb;
begin
 if not eeon_internal.has_role('student') or not row_security_active('public.recommendations') then raise exception 'wrong role';end if;
 if has_function_privilege(current_user,'public.ai_reserve(uuid,uuid,numeric,jsonb,boolean)','execute')
    or has_function_privilege(current_user,'public.ai_finish(uuid,jsonb)','execute')
    or has_table_privilege(current_user,'public.ai_prompt_logs','select')
    or has_table_privilege(current_user,'public.cases','select') then raise exception 'private grants';end if;
 if public.ai_candidates(10,'가상시 가구',0,12)->>'total' is distinct from '1'
   or public.ai_candidates(9,'가상시',0,12)->>'total' is distinct from '0'
   or public.ai_candidates(10,'가상시외',0,12)->>'total' is distinct from '0' then raise exception 'eligibility';end if;
 if public.ai_search(array[src],m,1536,10,'가상시',v)#>>'{0,body}' is distinct from '수학'
   or public.ai_search(array[src],m,1536,9,'가상시',v)<>'[]'::jsonb or public.ai_vector_ready('{}',m,1536,10,'가상시')
   then raise exception 'vector scope';end if;
 items:=jsonb_build_array(jsonb_build_object('source_id',src,'opportunity_id','40000000-0000-4000-8000-000000000005'));
 perform public.save_recommendation(rid,'recommendations',items,'rules');
 perform public.save_recommendation(rid,'recommendations',items,'rules');
 if (select count(*) from public.recommendation_items join public.recommendations using(recommendation_id) where request_id=rid)<>1
 then raise exception 'duplicate recommendation';end if;
end$$;
reset role;
set local role service_role;
do $$declare bid uuid:='40000000-0000-4000-8000-000000000003'; uid uuid:='40000000-0000-4000-8000-000000000001';
 rid uuid:='40000000-0000-4000-8000-000000000006'; job jsonb; fin jsonb; other jsonb;
begin
 job:=jsonb_build_object('request_id',rid,'operation_id',rid,'task_type','consultations','model','openai/gpt-5.4-mini',
  'upper',0.70,'messages','[{"role":"user","content":"수학"}]'::jsonb,'instruction_version','fixture','source_ids','[]'::jsonb);
 other:=job||jsonb_build_object('request_id',gen_random_uuid());
 if public.ai_reserve(bid,uid,1,job,true)<>'new' then raise exception 'reserve';end if;
 if public.ai_reserve(bid,uid,1,job,true)<>'existing' or public.ai_reserve(bid,uid,1,other,true)<>'blocked' then raise exception 'over limit';end if;
 fin:=jsonb_build_object('request_id',rid,'actual',null,'result','success','response_id','fixture-04');
 if public.ai_finish(bid,fin)<>'reserved' then raise exception 'unknown cost';end if;
 fin:=fin||'{"actual":0.30}'::jsonb;
 if public.ai_finish(bid,fin)<>'settled' then raise exception 'settlement';end if;
 if public.ai_finish(bid,fin)<>'existing' then raise exception 'duplicate';end if;
 if public.ai_reserve(bid,uid,1,other,false)<>'new' then raise exception 'remainder';end if;
end$$;
reset role;
do $$begin
 if not exists(select from public.ai_budgets where team='fixture' and period='04' and settled_usd=0.30 and reserved_usd=0.70)
 then raise exception 'accounting';end if;
end$$;
set local role authenticated;
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000002';
do $$begin
 if public.ai_prompt_export('40000000-0000-4000-8000-000000000006')->>'response_id' is distinct from 'fixture-04' then raise exception 'prompt trace';end if;
end$$;
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000001';
do $$begin
 if public.ai_prompt_export('40000000-0000-4000-8000-000000000006') is not null then raise exception 'prompt leak';end if;
end$$;
rollback;
