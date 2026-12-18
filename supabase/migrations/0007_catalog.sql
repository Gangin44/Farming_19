-- 03: source snapshots are private; the student RPC exposes only approved projections.
alter table public.sources add column dataset_id text,add column external_id text,add column source_mode text check(source_mode in ('file','api')),
 add column reference_date date,add column digest text,add column snapshot jsonb,add unique(agency,dataset_id,external_id);
alter table public.opportunities add column payload jsonb,add column revision int not null default 1;
alter table public.import_runs add column dataset_id text;
alter table public.cases add column source_id uuid references public.sources;
alter table public.tasks add column activity_day date,add column roadmap_stage int check(roadmap_stage between 1 and 5);
create unique index support_task on public.tasks(student_id,source_opportunity_id) where source_opportunity_id is not null;
create index support_title on public.opportunities(lower(title));
create index support_source on public.sources(dataset_id,reference_date);
revoke select on public.sources from authenticated;
grant select(source_id,agency,url,terms,collected_at,version,reference_date,dataset_id,external_id,source_mode) on public.sources to authenticated;
revoke insert(student_id,plan_id,title,due_at,source_resource_id,source_opportunity_id) on public.tasks from authenticated;
grant insert(student_id,plan_id,title,due_at,source_resource_id) on public.tasks to authenticated;
create policy task_consent on public.tasks as restrictive to authenticated using(eeon_internal.profile_allowed(auth.uid())) with check(eeon_internal.profile_allowed(auth.uid()));

create function public.catalog_failure(dataset text,reason text) returns void language sql security definer set search_path='' as $$
 insert into public.import_runs(dataset_id,status,summary) values(dataset,'failed',jsonb_build_object('errors',1,'reason',reason))
$$;
create function public.import_catalog(dataset text,batch jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare e jsonb;r jsonb;sid uuid;cid uuid;link uuid;old_hash text;old public.opportunities;stats jsonb;
 added int:=0;changed int:=0;duplicates int:=0;merged int:=0;key_name text;op_version int;
begin
 if jsonb_typeof(batch) is distinct from 'array' or jsonb_array_length(batch)=0 then raise exception 'invalid_input';end if;
 perform pg_advisory_xact_lock(730003);
 for e in select value from jsonb_array_elements(batch) loop
  r:=e->'row';sid:=(e->>'source_id')::uuid;key_name:=r->>'dataset_id';
  if key_name is distinct from dataset or r->>'source_mode' not in ('api','file') or r->>'external_id' like 'DEMO-%' or r->>'source_url' not like 'https://%' or r::text ~* '(servicekey|apikey|access_token)=|example\.invalid' then raise exception 'invalid_input';end if;
  select digest into old_hash from public.sources where source_id=sid for update;
  insert into public.sources(source_id,agency,dataset_id,external_id,source_mode,url,terms,version,reference_date,collected_at,digest,snapshot)
    values(sid,r->>'provider',dataset,r->>'external_id',r->>'source_mode',r->>'source_url',r->>'terms',r->>'version',(r->>'source_updated_on')::date,now(),e->>'digest',r)
    on conflict(source_id) do update set terms=excluded.terms,url=excluded.url,version=excluded.version,reference_date=excluded.reference_date,collected_at=now(),digest=excluded.digest,snapshot=excluded.snapshot;
  if old_hash=e->>'digest' then duplicates:=duplicates+1;continue;end if;
  if old_hash is null then added:=added+1;else changed:=changed+1;end if;
  if e->>'type'='opportunities' then
   cid:=(r->>'opportunity_id')::uuid;
   select * into old from public.opportunities where opportunity_id=cid for update;
   if old.opportunity_id is null or old.source_id=sid then
    insert into public.opportunities(opportunity_id,source_id,title,kind,target,region,opens_at,closes_at,original_date,time_specified,apply_url,review_required,payload)
    values(cid,sid,r->>'title',r->>'category',jsonb_build_object('min',r->>'grade_min','max',r->>'grade_max','eligibility',r->>'eligibility'),r->>'region',(r->>'opens_at')::timestamptz,(r->>'closes_at')::timestamptz,r->>'ends_on',length(r->>'ends_on')>10,nullif(r->>'apply_url',''),(r->>'review')::boolean,r)
    on conflict(opportunity_id) do update set title=excluded.title,kind=excluded.kind,target=excluded.target,region=excluded.region,opens_at=excluded.opens_at,closes_at=excluded.closes_at,original_date=excluded.original_date,time_specified=excluded.time_specified,apply_url=excluded.apply_url,review_required=excluded.review_required,payload=excluded.payload,revision=public.opportunities.revision+1;
    if old.opportunity_id is not null and exists(select from unnest(array['starts_on','ends_on','continuous','eligibility','benefit','apply_url','grade_min','grade_max','region','title']) k where old.payload->k is distinct from r->k) then
     insert into public.notifications(user_id,kind,source_id) select user_id,'support:'||(old.revision+1),cid from public.bookmarks where opportunity_id=cid on conflict do nothing;
    end if;
   elsif old_hash is null then merged:=merged+1;end if;
   -- Only an unpublished single-source staging ID may be promoted. Keep its version chain.
   insert into public.opportunity_sources(canonical_id,source_id,provider,dataset_id,external_id) values(cid,sid,r->>'provider',dataset,r->>'external_id')
    on conflict(provider,dataset_id,external_id) do update set canonical_id=excluded.canonical_id
     where public.opportunity_sources.canonical_id=excluded.canonical_id or
      (public.opportunity_sources.canonical_id=sid and exists(select from public.opportunities where opportunity_id=sid and review_required)) returning opportunity_source_id into link;
   if link is null then raise exception 'mapping_conflict';end if;
   if sid<>cid then delete from public.opportunities where opportunity_id=sid and review_required and not exists(select from public.opportunity_sources where canonical_id=sid);end if;
   select count(*)+1 into op_version from public.opportunity_versions where opportunity_source_id=link;
   insert into public.opportunity_versions(opportunity_source_id,version,snapshot) values(link,op_version::text,r);
  elsif e->>'type'='resources' then
   insert into public.resources(resource_id,source_id,kind,title,metadata) values(sid,sid,r->>'kind',r->>'title',r)
    on conflict(resource_id) do update set kind=excluded.kind,title=excluded.title,metadata=excluded.metadata;
  elsif e->>'type'='cases' then
   insert into public.cases(case_id,source_id,synthetic,summary) values(sid,sid,false,r) on conflict(case_id) do update set summary=excluded.summary;
  elsif e->>'type'='admissions' then
   insert into public.admission_rules(admission_rule_id,source_id,school_year,school,department,track,requirements,original,version,location,collected_at,material_type)
    values(sid,sid,(r->>'admission_year')::int,r->>'school',r->>'major',r->>'track',r,r->>'criterion',r->>'version',r->>'location',now(),'모집요강')
    on conflict(admission_rule_id) do update set school_year=excluded.school_year,school=excluded.school,department=excluded.department,track=excluded.track,requirements=excluded.requirements,original=excluded.original,version=excluded.version,location=excluded.location,collected_at=now();
  else raise exception 'invalid_input';end if;
 end loop;
 stats:=jsonb_build_object('added',added,'changed',changed,'duplicates',duplicates,'merged',merged,'errors',0);
 insert into public.import_runs(dataset_id,status,summary) values(dataset,'success',stats);return stats;
end$$;

create function public.catalog_metrics() returns jsonb language sql stable security definer set search_path='' as $$
 with actual as (select o.* from public.opportunities o join public.sources s using(source_id) where s.source_mode in ('api','file') and o.payload is not null),
 verified as (select * from actual where not review_required and payload->>'audience'='youth')
 select jsonb_build_object('verified',count(*),'target',1000,'remaining',greatest(0,1000-count(*)),
 'open',count(*) filter(where ((opens_at<=now() and closes_at>=now()) or (payload->>'continuous'='true' and (opens_at is null or opens_at<=now()))) and apply_url is not null and coalesce(payload->>'eligibility','')<>'' and payload->>'eligibility' !~ '미확인|확인 필요' and coalesce(region,'')<>'' and coalesce(payload->>'grade_min','')<>'' and coalesce(payload->>'grade_max','')<>''),
 'pending',(select count(*) from actual where review_required),'errors',(select count(*) from public.import_runs where status='failed')) from verified
$$;
revoke all on function public.catalog_failure(text,text),public.import_catalog(text,jsonb),public.catalog_metrics() from public,anon,authenticated;
grant execute on function public.catalog_failure(text,text),public.import_catalog(text,jsonb),public.catalog_metrics() to service_role;

create function public.support_action(cmd jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare op text:=cmd->>'op';uid uuid:=auth.uid();oid uuid:=(cmd->>'id')::uuid;answer jsonb;notice public.opportunities;
begin
 if uid is null or not exists(select from public.profiles where user_id=uid) then raise exception 'unauthenticated';end if;
 if op='opportunities' then
  select jsonb_agg(o.payload||jsonb_build_object('saved',exists(select from public.bookmarks b where b.user_id=uid and b.opportunity_id=o.opportunity_id),
   'sources',(select jsonb_agg(s.snapshot-array['metadata','eligibility','benefit']) from public.opportunity_sources os join public.sources s using(source_id) where os.canonical_id=o.opportunity_id and s.snapshot->>'review'='false')) order by o.title,o.opportunity_id)
  into answer from public.opportunities o where not o.review_required and o.payload is not null and (oid is null or o.opportunity_id=oid)
   and (cmd->>'category' is null or o.kind=cmd->>'category') and strpos(lower(concat_ws(' ',o.title,o.payload->>'provider',o.payload->>'benefit')),lower(coalesce(cmd->>'query','')))>0;
  elsif op='resources' then select jsonb_agg(metadata||jsonb_build_object('id',resource_id) order by resource_id) into answer from public.resources;
  elsif op='cases' then select jsonb_agg(summary||jsonb_build_object('case_id',case_id) order by case_id) into answer from public.cases;
 elsif op='admission_rules' then select jsonb_agg(requirements||jsonb_build_object('id',admission_rule_id) order by admission_rule_id) into answer from public.admission_rules;
 elsif op='notifications' then
  select jsonb_agg(jsonb_build_object('source_opportunity_id',n.source_id,'title',o.title,'created_at',n.created_at) order by n.created_at desc) into answer
   from public.notifications n join public.opportunities o on n.source_id=o.opportunity_id where n.user_id=uid and n.kind like 'support:%' and not o.review_required;
 elsif op='tasks' and eeon_internal.eligible(uid,'profile') then
  select jsonb_agg(jsonb_build_object('source_opportunity_id',t.source_opportunity_id,'task_id',t.task_id,'title',o.title,'day',t.activity_day,'stage',t.roadmap_stage) order by t.activity_day,t.task_id)
    into answer from public.tasks t join public.opportunities o on o.opportunity_id=t.source_opportunity_id where t.student_id=uid and not o.review_required;
 elsif op='data_error_reports' and eeon_internal.has_role('admin') then
  select jsonb_agg(to_jsonb(d)-'reporter_id' order by created_at desc) into answer from public.data_error_reports d;
 elsif eeon_internal.has_role('student') and op in ('task','save','remove','report') then
  select * into notice from public.opportunities where opportunity_id=oid and not review_required for share;
  if op='report' then
   if not coalesce((cmd->>'target_type'='opportunity' and notice.opportunity_id is not null) or (cmd->>'target_type'='resource' and exists(select from public.resources where resource_id=oid)) or (cmd->>'target_type'='admission_rule' and exists(select from public.admission_rules where admission_rule_id=oid)),false) then raise exception 'not_found';end if;
   if length(trim(cmd->>'reason')) not between 2 and 500 then raise exception 'invalid_input';end if;
   insert into public.data_error_reports(target_type,target_id,reporter_id,reason) values(cmd->>'target_type',oid,uid,cmd->>'reason') returning jsonb_build_object('report_id',data_error_report_id,'status',status) into answer;
  elsif notice.opportunity_id is null then raise exception 'not_found';
  elsif op='task' then
   if not eeon_internal.eligible(uid,'profile') or cmd->>'day' is null or cmd->>'stage' is null then raise exception 'forbidden';end if;
   insert into public.tasks(student_id,source_opportunity_id,title,activity_day,roadmap_stage,due_at) values(uid,oid,notice.title,(cmd->>'day')::date,(cmd->>'stage')::int,((cmd->>'day')::date+time '23:59:59') at time zone 'Asia/Seoul')
   on conflict(student_id,source_opportunity_id) where source_opportunity_id is not null do update set activity_day=excluded.activity_day,roadmap_stage=excluded.roadmap_stage,due_at=excluded.due_at
   returning jsonb_build_object('task_id',task_id,'source_opportunity_id',source_opportunity_id,'day',activity_day,'stage',roadmap_stage) into answer;
  elsif op='save' then insert into public.bookmarks(user_id,opportunity_id) values(uid,oid) on conflict do nothing;return '{"saved":true}'::jsonb;
  else delete from public.bookmarks where user_id=uid and opportunity_id=oid;return '{"saved":false}'::jsonb;end if;
 else raise exception 'forbidden';end if;
 return coalesce(answer,'[]'::jsonb);
end$$;
revoke all on function public.support_action(jsonb) from public,anon;
grant execute on function public.support_action(jsonb) to authenticated;