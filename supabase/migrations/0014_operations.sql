alter table public.profiles add column participation_limited boolean not null default false,add column reviewed_at timestamptz;
alter table public.lessons add column first_entry timestamptz,add column last_exit timestamptz;
alter table public.flags add column resolution text,add column restriction text,add column center_id uuid references public.resources;
alter table public.policy_reports alter column demand drop not null;
alter table public.policy_reports drop constraint policy_reports_region_period_key;
alter table public.policy_reports add column operator_id uuid references public.profiles,add column snapshot jsonb;
create table public.correction_history(change_id uuid primary key default gen_random_uuid(),report_id uuid not null references public.data_error_reports,
 operator_id uuid not null references public.profiles,status text not null,resolution text not null,created_at timestamptz not null default now());
create table public.import_jobs(job_id uuid primary key default gen_random_uuid(),operator_id uuid not null references public.profiles,dataset_id text not null,
 status text not null default 'queued',created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create unique index one_import on public.import_jobs(dataset_id) where status in ('queued','running');
alter table public.correction_history enable row level security;
alter table public.import_jobs enable row level security;
revoke all on public.correction_history,public.import_jobs from public,anon,authenticated;
revoke all on public.policy_reports from public,anon,authenticated;

create function public.catalog_job(job uuid default null,result text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare work public.import_jobs;begin
 if job is null then
  select * into work from public.import_jobs where status='queued' order by created_at limit 1 for update skip locked;
  if not found then return '{}'::jsonb;end if;
  update public.import_jobs set status='running',updated_at=now() where job_id=work.job_id;
  return jsonb_build_object('job_id',work.job_id,'dataset_id',work.dataset_id);
 end if;
 if result is null or result not in ('failed','success') then raise exception 'invalid_input';end if;
 update public.import_jobs set status=result,updated_at=now() where job_id=job and status='running';
 if not found then raise exception 'invalid_state';end if;
 return jsonb_build_object('status',result);
end$$;
revoke all on function public.catalog_job(uuid,text) from public,anon,authenticated;
grant execute on function public.catalog_job(uuid,text) to service_role;

alter function eeon_internal.valid_pair(uuid,uuid) rename to baseline_pair;
create function eeon_internal.valid_pair(s uuid,t uuid) returns boolean language sql stable security definer set search_path='' as $$
 select eeon_internal.baseline_pair(s,t) and not exists(select from public.profiles where user_id in(s,t) and participation_limited)
$$;
revoke all on function eeon_internal.valid_pair(uuid,uuid) from public,anon,authenticated;
alter function public.lesson_action(jsonb) rename to base_lesson_action;
revoke all on function public.base_lesson_action(jsonb) from public,anon,authenticated;
create function public.lesson_action(cmd jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare lid uuid:=(cmd->>'lid')::uuid;res jsonb;begin
 if cmd->>'op'='presence' then
  if not eeon_internal.can_lesson(lid,'approved') then raise exception 'not_found';end if;
  if cmd->>'state'='enter' then update public.lessons set first_entry=coalesce(first_entry,now()),last_exit=null where lesson_id=lid;
  elsif cmd->>'state'='leave' then update public.lessons set last_exit=now() where lesson_id=lid;
  else raise exception 'invalid_input';end if;
  return jsonb_build_object('state',cmd->>'state');
 elsif cmd->>'op'='flags' and eeon_internal.has_role('admin') then
  select jsonb_agg((to_jsonb(f)-'assigned_to'-'reporter_id')||jsonb_build_object('reported',coalesce(p.body,c.body)) order by f.created_at desc) into res
    from public.flags f left join public.posts p using(post_id) left join public.comments c on c.comment_id=f.comment_id where assigned_to=auth.uid();
  return coalesce(res,'[]'::jsonb);
 end if;
 return public.base_lesson_action(cmd);
end$$;
revoke all on function public.lesson_action(jsonb) from public,anon;
grant execute on function public.lesson_action(jsonb) to authenticated;

create view eeon_internal.engagement as select m.match_id,m.student_id,coalesce(nullif(trim(p.member_data->>'region'),''),'미확인') area,
 (m.created_at at time zone 'Asia/Seoul')::date AS "day",m.status,l.lesson_id is not null approved,
 case when a.certified_at is not null then floor(extract(epoch from m.ends_at-m.starts_at)/60) else 0 end minutes
 from public.matches m join public.profiles p on p.user_id=m.student_id left join public.lessons l using(match_id) left join public.mentor_activities a using(lesson_id);
revoke all on eeon_internal.engagement from public,anon,authenticated;

create function public.operator_action(cmd jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();op text:=cmd->>'op';k uuid:=(cmd->>'id')::uuid;res jsonb;target uuid;decision text:=cmd->>'action';why text:='management';
 outcome text:='ok';f public.flags;area_name text:=coalesce(cmd->>'region','');staff uuid:=(cmd->>'staff')::uuid;
begin
 if uid is null then raise exception 'unauthenticated';end if;
 if op='visible' then
  select jsonb_agg(a order by created_at desc) into res from public.announcements a where visible and (audience='all' or eeon_internal.has_role(audience));
  return coalesce(res,'[]'::jsonb);
 end if;
 if not eeon_internal.has_role('admin') then raise exception 'not_found';end if;
 if op='dashboard' then
  select jsonb_build_object('requested',count(*),'users',count(distinct student_id),'approved',count(*) filter(where approved),
   'active',count(*) filter(where status='approved'),'completed',count(*) filter(where status='completed'),'cancelled',count(*) filter(where status='cancelled'),
   'minutes',coalesce(sum(minutes),0)) into res from eeon_internal.engagement where day between (cmd->>'start')::date and (cmd->>'end')::date
    and (area_name='' or area=area_name);
  if area_name<>'' and (res->>'users')::int<10 then return '{"users":0}'::jsonb;end if;
 elsif op='trend' then
  select jsonb_agg(t) into res from (select area region,to_char(day,'YYYY-MM') period,count(*) requests,count(distinct student_id) people
   from eeon_internal.engagement group by area,to_char(day,'YYYY-MM') having count(distinct student_id)>=10) t;
 elsif op='snapshot' then
  if jsonb_typeof(cmd->'items') is distinct from 'array' or jsonb_array_length(cmd->'items')=0 then raise exception 'invalid_input';end if;
  if exists(select from jsonb_array_elements(cmd->'items') x where not exists(select from eeon_internal.engagement where area=x->>'region' and to_char(day,'YYYY-MM')=cmd->>'period'
      group by area having count(distinct student_id)>=10 and count(distinct student_id)=(x->>'people')::int and count(*)=(x->>'current')::int)) then raise exception 'invalid_state';end if;
  insert into public.policy_reports(region,period,group_size,operator_id,snapshot) values('집계',cmd->>'period',
    (select min((x->>'people')::int) from jsonb_array_elements(cmd->'items') x),uid,cmd->'items') returning policy_report_id into k;
  res:=jsonb_build_object('policy_report_id',k);why:='aggregate';
 elsif op='download' then
  select snapshot into res from public.policy_reports where policy_report_id=k and operator_id=uid;
  if not found then raise exception 'not_found';end if;why:='aggregate';
 elsif op='members' then
  select jsonb_agg(jsonb_build_object('user_id',p.user_id,'role',p.role,'limited',p.participation_limited,'reviewed',p.reviewed_at is not null,
   'verified',eeon_internal.eligible(p.user_id,'profile'),'verification_status',m.verification_status) order by p.created_at desc)
  into res from public.profiles p left join public.mentor_profiles m on m.mentor_id=p.user_id where p.role<>'admin';
 elsif op='member' then
  perform 1 from public.profiles where user_id=k and role<>'admin' for update;
  if not found then raise exception 'not_found';end if;
  if decision='check' then update public.profiles set reviewed_at=now() where user_id=k;
  elsif decision='recheck' then update public.mentor_profiles set verification_status='pending' where mentor_id=k;
   if not found then raise exception 'invalid_state';end if;
  elsif decision in ('limit','release') then update public.profiles set participation_limited=(decision='limit') where user_id=k;
  else raise exception 'invalid_state';end if;
  outcome:=decision;res:=jsonb_build_object('action',decision);
 elsif op='monitor' then
  select jsonb_agg(jsonb_build_object('lesson_id',l.lesson_id,'subject',m.subject,'status',m.status,'started',l.first_entry,'ended',
    coalesce(l.last_exit,(select max(created_at) from public.match_history h where h.match_id=m.match_id and h.status in ('cancelled','completed'))),
    'flags',(select count(*) from public.flags x where x.lesson_id=l.lesson_id and x.status='open')) order by l.created_at desc)
  into res from public.lessons l join public.matches m using(match_id);
 elsif op='decision' then
  select * into f from public.flags where flag_id=k and assigned_to=uid and status='open' and lesson_id is not null for update;
  if not found then raise exception 'not_found';end if;
  if cmd->>'restrict' in ('student','mentor') then
   select case when cmd->>'restrict'='student' then student_id else mentor_id end into target from public.matches join public.lessons using(match_id) where lesson_id=f.lesson_id;
   update public.profiles set participation_limited=true where user_id=target;
  end if;
  update public.flags set status='resolved',resolution=cmd->>'resolution',restriction=cmd->>'restrict',center_id=(cmd->>'center_id')::uuid where flag_id=k;
  why:=f.purpose;outcome:=cmd->>'resolution';res:=jsonb_build_object('status','resolved','lesson_id',f.lesson_id);
 elsif op='staff' then
  select jsonb_agg(jsonb_build_object('user_id',user_id)) into res from public.profiles where role='admin';
 elsif op='assign' then
  if not exists(select from public.profiles where role='admin' and user_id=staff) then raise exception 'not_found';end if;
  update public.tickets set assigned_to=staff where ticket_id=k and (assigned_to=uid or assigned_to is null) and answer is null;
  if not found then raise exception 'not_found';end if;
  res:='{"assigned":true}'::jsonb;why:='support';
 elsif op='audit_logs' then select jsonb_agg(a) into res from (select * from public.audit_logs order by created_at desc limit 100) a;
 elsif op='imports' then
  return jsonb_build_object('runs',coalesce((select jsonb_agg(jsonb_build_object('dataset_id',dataset_id,'status',status,'created_at',created_at,'summary',summary) order by created_at desc)
    from public.import_runs where dataset_id is not null),'[]'),
    'sources',coalesce((select jsonb_agg(t) from (select dataset_id,agency provider,source_mode mode,max(collected_at) collected,count(*) records from public.sources group by dataset_id,agency,source_mode)t),'[]'),
    'jobs',coalesce((select jsonb_agg(jsonb_build_object('dataset_id',dataset_id,'status',status) order by created_at desc) from public.import_jobs where status in ('queued','running')),'[]'));
 elsif op='queue' then
  insert into public.import_jobs(operator_id,dataset_id) values(uid,cmd->>'dataset') returning job_id into k;
  res:=jsonb_build_object('job_id',k,'status','queued');why:='collection';
 elsif op='data_error_reports' then
  select jsonb_agg(jsonb_build_object('report_id',d.data_error_report_id,'target_id',d.target_id,'reason',d.reason,'status',d.status,
    'title',coalesce(o.title,s.snapshot->>'title',s.snapshot->>'school'),'url',s.url,'resolution',
     (select h.resolution from public.correction_history h where h.report_id=d.data_error_report_id order by h.created_at desc limit 1)) order by d.created_at desc)
    into res from public.data_error_reports d left join public.opportunities o on o.opportunity_id=d.target_id
    left join public.sources s on s.source_id=coalesce(o.source_id,d.target_id);
 elsif op='correction' then
  update public.data_error_reports set status=cmd->>'status',resolved_by=uid where data_error_report_id=k;
  if not found then raise exception 'not_found';end if;
  insert into public.correction_history(report_id,operator_id,status,resolution) values(k,uid,cmd->>'status',cmd->>'resolution');
  outcome:=cmd->>'status';res:=jsonb_build_object('status',outcome);why:='correction';
 elsif op='announcements' then select jsonb_agg(a order by created_at desc) into res from public.announcements a;
 elsif op='notice' then
  if cmd->>'audience' not in ('all','student','mentor') then raise exception 'invalid_input';end if;
  if k is null then
    insert into public.announcements(audience,body,visible) values(cmd->>'audience',cmd->>'body',(cmd->>'visible')::boolean) returning announcement_id into k;
  else
    update public.announcements set audience=cmd->>'audience',body=cmd->>'body',visible=(cmd->>'visible')::boolean where announcement_id=k;
    if not found then raise exception 'not_found';end if;
  end if;res:=jsonb_build_object('announcement_id',k);
 else raise exception 'not_found';end if;
 if op in ('snapshot','download','member','decision','assign','queue','correction','notice') then
   insert into public.audit_logs(actor_id,action,target_id,reason_code,result) values(uid,op,k,why,outcome);
 end if;
 return coalesce(res,'[]'::jsonb);
end$$;
revoke all on function public.operator_action(jsonb) from public,anon;
grant execute on function public.operator_action(jsonb) to authenticated;
