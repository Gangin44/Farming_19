-- 04. Only the server-side worker can call these two accounting entry points.
alter table public.ai_usage_logs add column outcome text check(outcome in ('success','invalid','error','timeout')),
 add column response_id text,add column task_type text,add column instruction_version text;
create function public.ai_reserve(bid uuid,uid uuid,app_limit numeric,job jsonb,log_enabled boolean)
returns text language plpgsql security definer set search_path='' as $$
declare b public.ai_budgets; rid uuid:=(job->>'request_id')::uuid; op uuid:=(job->>'operation_id')::uuid;
 cap numeric:=ceil((job->>'upper')::numeric*1e9)/1e9; model_name text:=job->>'model';task text:=job->>'task_type';
 fixture boolean; state text;
begin
 select * into b from public.ai_budgets where budget_id=bid for update;
 if not found or app_limit is null or app_limit<=0 or cap is null or cap<=0 or rid is null or op is null then return 'blocked';end if;
 if exists(select from public.ai_usage_logs where request_id=rid) then return 'existing';end if;
 if b.reserved_usd+b.settled_usd+cap>least(b.limit_usd,app_limit) then return 'blocked';end if;
 select (environment='test_only' and test_allowed and coalesce(current_setting('eeon.isolated_test',true),'')='on') into fixture
 from public.profiles p where p.user_id=uid and ((task='document' and p.role='admin') or
  (task in ('recommendations','consultations','query') and p.role='student' and eeon_internal.eligible(uid,'profile')));
 if not found or (log_enabled and not fixture) or model_name is distinct from
   (case when task in ('document','query') then 'openai/text-embedding-3-small' else 'openai/gpt-5.4-mini' end)
 then return 'blocked';end if;
 state:=eeon_internal.reserve_ai(bid,rid,uid,op,model_name,cap,fixture);
 if state<>'new' then return 'existing';end if;
 update public.ai_usage_logs set task_type=task,instruction_version=job->>'instruction_version',
  evidence_ids=array(select value::uuid from jsonb_array_elements_text(job->'source_ids')) where request_id=rid;
 if log_enabled then
  if coalesce(jsonb_array_length(job->'messages'),0)=0 then raise exception 'invalid_input';end if;
  insert into public.ai_prompt_logs(request_id,task_id,task_type,instruction_version,sequence,messages,system_prompt,user_prompt)
  values(rid,op,task,job->>'instruction_version',1,job->'messages',
    case when job#>>'{messages,0,role}'='system' then job#>>'{messages,0,content}' end,job#>>'{messages,-1,content}');
 end if;
 return 'new';
end$$;
create function public.ai_finish(bid uuid,outcome jsonb) returns text language plpgsql security definer set search_path='' as $$
declare rid uuid:=($2->>'request_id')::uuid; u public.ai_usage_logs; amount numeric:=ceil(($2->>'actual')::numeric*1e9)/1e9;
 inp int:=($2->>'input')::int; outp int:=($2->>'output')::int;
begin
 perform 1 from public.ai_budgets where budget_id=bid for update;
 select * into strict u from public.ai_usage_logs where budget_id=bid and request_id=rid for update;
 if u.status='settled' then return 'existing';end if;
 if amount<0 or amount>u.reserved_usd or inp<0 or outp<0 then raise exception 'invalid_input';end if;
 update public.ai_usage_logs set outcome=coalesce(u.outcome,$2->>'result'),duration_ms=coalesce(u.duration_ms,($2->>'duration')::int),
  response_id=coalesce(u.response_id,$2->>'response_id'),input_tokens=coalesce(inp,u.input_tokens),output_tokens=coalesce(outp,u.output_tokens)
  where request_id=rid;
 update public.ai_prompt_logs p set response_id=coalesce(p.response_id,$2->>'response_id') where request_id=rid;
 -- An absent cost leaves the reservation in place until an authorized reconciliation.
 return eeon_internal.settle_ai(bid,rid,amount,coalesce(inp,u.input_tokens),coalesce(outp,u.output_tokens));
end$$;
revoke all on function public.ai_reserve(uuid,uuid,numeric,jsonb,boolean),public.ai_finish(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ai_reserve(uuid,uuid,numeric,jsonb,boolean),public.ai_finish(uuid,jsonb) to service_role;
-- Synthetic prompt text is readable only through the isolated-admin export.
revoke select on public.ai_prompt_logs from authenticated;
create function public.ai_prompt_export(rid uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('request_id',u.request_id,'model',u.model,'outcome',u.outcome,'status',u.status,
   'actual_usd',u.actual_usd,'reserved_usd',u.reserved_usd,'cost_status',case when u.actual_usd is null then '미확인' else '정산' end,
   'input_tokens',u.input_tokens,'output_tokens',u.output_tokens,'duration_ms',u.duration_ms,'evidence_ids',u.evidence_ids,'response_id',u.response_id,'task_id',p.task_id,'task_type',p.task_type,
   'instruction_version',p.instruction_version,'messages',p.messages,'sequence',p.sequence)
 from public.ai_prompt_logs p join public.ai_usage_logs u using(request_id)
 join public.profiles viewer on viewer.user_id=auth.uid()
 where u.synthetic and u.request_id=rid and viewer.role='admin' and viewer.test_allowed and viewer.environment='test_only'
   and current_setting('eeon.isolated_test',true)='on'
$$;
revoke all on function public.ai_prompt_export(uuid) from public,anon;
grant execute on function public.ai_prompt_export(uuid) to authenticated;
