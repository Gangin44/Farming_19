-- 05. The same student RPC drives entry, correction, simulation inputs and dashboard.
alter table public.plans add column settings jsonb;
alter table public.tasks add column generated boolean not null default false,add column evidence_id uuid references public.sources;
create unique index one_study_source on public.tasks(student_id,source_resource_id) where source_resource_id is not null;
create index task_evidence on public.tasks(evidence_id);
create index plan_current on public.plans(student_id,created_at desc);
create policy plan_purpose on public.plans as restrictive to authenticated using(eeon_internal.profile_allowed(auth.uid())) with check(eeon_internal.profile_allowed(auth.uid()));
create policy log_purpose on public.study_logs as restrictive to authenticated using(eeon_internal.profile_allowed(auth.uid())) with check(eeon_internal.profile_allowed(auth.uid()));
create policy report_purpose on public.reports as restrictive to authenticated using(eeon_internal.profile_allowed(auth.uid()));
create function public.learning_action(cmd jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();op text:=cmd->>'op';d jsonb:=cmd->'data';k uuid:=(cmd->>'id')::uuid;pid uuid;t jsonb;
begin
 perform 1 from public.profiles where user_id=uid and role='student' for update;
 if not found or not eeon_internal.eligible(uid,'profile') then raise exception 'forbidden';end if;
 if op='read' then
  return jsonb_build_object(
   'record',(select details||jsonb_build_object('record_id',record_id) from public.student_records where student_id=uid and details?'style' order by created_at desc limit 1),
   'logs',coalesce((select jsonb_agg((result-'assessment')||jsonb_build_object('study_log_id',study_log_id) order by created_at,study_log_id)
    from public.study_logs where student_id=uid and result?'subject'),'[]'),
   'plan',(select settings||jsonb_build_object('plan_id',plan_id) from public.plans where student_id=uid and settings is not null order by created_at desc limit 1),
   'tasks',coalesce((select jsonb_agg(jsonb_build_object('task_id',task_id,'title',title,'day',activity_day,'stage',roadmap_stage,
    'generated',generated,'source_resource_id',source_resource_id,'source_opportunity_id',source_opportunity_id,'source_id',evidence_id,'done',completed_at is not null)
    order by created_at,roadmap_stage,task_id) from public.tasks where student_id=uid and roadmap_stage is not null),'[]'),
   'calendar',coalesce((select jsonb_agg(jsonb_build_object('lesson_id',lesson_id,'subject',subject,'starts_at',starts_at,'ends_at',ends_at))
     from public.matches join public.lessons using(match_id) where student_id=uid and status='approved'),'[]'),
   'notifications',coalesce((select jsonb_agg(jsonb_build_object('kind',kind,'source_id',source_id) order by created_at desc) from public.notifications where user_id=uid),'[]'),
   'announcements',coalesce((select jsonb_agg(jsonb_build_object('body',body,'created_at',created_at) order by created_at desc) from public.announcements where visible and audience in ('student','all')),'[]'));
 elsif op='survey' then
  if k is null then insert into public.student_records(student_id,goal,details) values(uid,d->>'goal',d) returning record_id into k;
  else update public.student_records set goal=d->>'goal',details=d where student_id=uid and record_id=k;
   if not found then raise exception 'not_found';end if;
  end if;return jsonb_build_object('record_id',k);
 elsif op='log' then
  if k is null then insert into public.study_logs(student_id,minutes,result) values(uid,(d->>'minutes')::int,d-'assessment') returning study_log_id into k;
  else update public.study_logs set result=d-'assessment',minutes=(d->>'minutes')::int where student_id=uid and study_log_id=k;
   if not found then raise exception 'not_found';end if;
  end if;return jsonb_build_object('study_log_id',k);
 elsif op='plan' then
  select plan_id into pid from public.plans where student_id=uid and settings is not null order by created_at desc limit 1;
  if k is not null and k is distinct from pid then raise exception 'not_found';end if;
  if jsonb_array_length(cmd->'tasks') is distinct from 5 then raise exception 'invalid_input';end if;
  if pid is null then insert into public.plans(student_id,goal,track,exam_date,settings) values(uid,d->>'goal',d->>'track',(d->>'exam_date')::date,d) returning plan_id into pid;
  else update public.plans set goal=d->>'goal',track=d->>'track',exam_date=(d->>'exam_date')::date,settings=d where plan_id=pid;
  end if;
  delete from public.tasks where student_id=uid and generated and completed_at is null and not exists(select from public.study_logs l where l.task_id=tasks.task_id);
  for t in select value from jsonb_array_elements(cmd->'tasks') loop
   insert into public.tasks(student_id,plan_id,title,activity_day,roadmap_stage,evidence_id,generated)
    select uid,pid,t->>'title',(t->>'day')::date,(t->>'stage')::int,(t->>'source_id')::uuid,true
    where not exists(select from public.tasks where student_id=uid and generated and completed_at is not null and title=t->>'title' and roadmap_stage=(t->>'stage')::int);
  end loop;return jsonb_build_object('plan_id',pid);
 elsif op='task' then
  insert into public.tasks(student_id,title,activity_day,roadmap_stage,source_resource_id)
   values(uid,d->>'title',(d->>'day')::date,(d->>'stage')::int,(d->>'source_resource_id')::uuid)
   on conflict(student_id,source_resource_id) where source_resource_id is not null do update set activity_day=excluded.activity_day,roadmap_stage=excluded.roadmap_stage
   returning task_id into k;
 elsif op='edit' then
  update public.tasks set title=case when source_opportunity_id is null and source_resource_id is null then coalesce(d->>'title',title) else title end,
    activity_day=coalesce((d->>'day')::date,activity_day),roadmap_stage=coalesce((d->>'stage')::int,roadmap_stage),
    completed_at=case when d?'done' then case when (d->>'done')::boolean then coalesce(completed_at,now()) end else completed_at end
    where task_id=k and student_id=uid;
  if not found then raise exception 'not_found';end if;
 else raise exception 'invalid_input';end if;
 return jsonb_build_object('task_id',k);
end$$;
revoke all on function public.learning_action(jsonb) from public,anon;
grant execute on function public.learning_action(jsonb) to authenticated;
