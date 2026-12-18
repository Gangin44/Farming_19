-- Operator-only readback. No personal fields, raw snapshots, tokens or provider keys.
begin read only;
-- Expect zero mismatches. Check RPC parameter names as required by PostgREST.
with expected(fn,args,caller) as (values
 ('my_account','','authenticated'),('register_member','kind','authenticated'),
 ('save_member','payload','authenticated'),('member_consent','op,scope_name','authenticated'),
 ('mentor_directory','','authenticated'),('shared_goal','rid,mid','authenticated'),
 ('match_detail','mid','authenticated'),('transition_match','mid,act','authenticated'),
 ('support_action','cmd','authenticated'),('funding_references','cmd','authenticated'),
 ('meeting_action','cmd','authenticated'),('learning_action','cmd','authenticated'),
 ('lesson_action','cmd','authenticated'),('social_action','cmd','authenticated'),('operator_action','cmd','authenticated'),
 ('ai_candidates','school_grade,area,offset_n,page_size','authenticated'),('ai_cases','','authenticated'),
 ('ai_vector_ready','allowed_ids,model_name,dims,school_grade,area','authenticated'),
 ('ai_search','allowed_ids,model_name,dims,school_grade,area,query_vector','authenticated'),
 ('save_recommendation','rid,task,items,model_name','authenticated'),('ai_documents','offset_n','authenticated'),
 ('ai_link_chunk','doc,revision,part,digest,dims,model_name,embedding_text,expected_body','authenticated'),
 ('ai_prompt_export','rid','authenticated'),('ai_reserve','bid,uid,app_limit,job,log_enabled','service_role'),
 ('ai_finish','bid,outcome','service_role'),('attest_identity','uid,ref,method,band,expiry','service_role'),
 ('import_catalog','dataset,batch','service_role'),('catalog_failure','dataset,reason','service_role'),
 ('catalog_job','job,result','service_role'),('catalog_metrics','','service_role')
), actual as (select p.oid,p.proname,coalesce(p.proargnames[1:p.pronargs],array[]::text[]) names
 from pg_proc p where p.pronamespace='public'::regnamespace)
select fn,caller from expected e where not exists(select from actual a where a.proname=e.fn
 and a.names @> string_to_array(e.args,',') and a.names <@ string_to_array(e.args,',')
 and (e.fn='register_member' or has_function_privilege(e.caller,a.oid,'execute'))
 and (e.caller<>'service_role' or not has_function_privilege('authenticated',a.oid,'execute')));
select public.catalog_metrics();
select s.dataset_id,count(*) as rows,
 count(*) filter(where o.review_required and o.payload->>'review'='true'
 and s.source_mode='file' and s.agency='한국장학재단' and s.reference_date is not null
 and s.url='https://www.data.go.kr/data/'||s.dataset_id||'/fileData.do') as reference_rows
 from public.opportunities o join public.sources s using(source_id)
 where s.dataset_id in ('15116988','15028252') group by s.dataset_id;
select s.dataset_id,r.kind,count(*) as rows from public.resources r join public.sources s using(source_id)
 where r.kind in ('직업','학과','대학') group by s.dataset_id,r.kind;
select role,count(*) from public.profiles where environment='test_only' and test_allowed group by role;
select count(*) as ai_budget_rows from public.ai_budgets;
select status,outcome,count(*) from public.ai_usage_logs group by status,outcome;
commit;