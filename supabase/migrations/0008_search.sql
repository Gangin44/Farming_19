-- 04. Apply once after 0007. PostgreSQL 15+, same transaction as the rest of this file.
set local search_path=public,extensions,pg_catalog;
create function eeon_internal.candidate_rows(school_grade int,area text)
returns setof public.opportunities language sql stable security definer set search_path='' as $$
 select o.* from public.opportunities o join public.sources src using(source_id)
 where eeon_internal.has_role('student') and eeon_internal.eligible(auth.uid(),'profile')
   and src.source_mode in ('api','file') and not o.review_required and o.payload->>'audience'='youth'
   and school_grade between 1 and 12 and school_grade between nullif(o.target->>'min','')::int and nullif(o.target->>'max','')::int
   and exists(select from unnest(string_to_array(o.region,'|')) r where r='전국' or (r<>'' and (r=area or left(area,length(r)+1)=r||' ')))
   and ((o.opens_at<=now() and o.closes_at>=now()) or (o.payload->>'continuous'='true' and (o.opens_at is null or o.opens_at<=now())))
   and coalesce(o.apply_url,'')<>'' and coalesce(o.target->>'eligibility','')<>'' and o.target->>'eligibility' !~ '미확인|확인 필요'
$$;
create function public.ai_candidates(school_grade int,area text,offset_n int,page_size int)
returns jsonb language sql stable security definer set search_path='' as $$
 with pool as materialized (select opportunity_id,source_id,payload from eeon_internal.candidate_rows(school_grade,area)),
 page as (select * from pool order by opportunity_id limit least(30,greatest(1,page_size)) offset greatest(0,offset_n)),
 totals as (select count(*) n from pool)
 select jsonb_build_object('items',coalesce((select jsonb_agg(payload||jsonb_build_object('source_id',source_id) order by opportunity_id) from page),'[]'),
   'total',n,'next_cursor',case when offset_n+page_size<n then (offset_n+page_size)::text end) from totals
$$;
-- The 03 RPC used to return every raw case. Only the student projection is needed.
alter function public.support_action(jsonb) set schema eeon_internal;
revoke all on function eeon_internal.support_action(jsonb) from public,anon,authenticated;
create function public.support_action(cmd jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if cmd->>'op'='cases' then raise exception 'forbidden';end if;
 result:=eeon_internal.support_action(cmd);
 if cmd->>'op'='data_error_reports' then
  select coalesce(jsonb_agg((e-'data_error_report_id')||jsonb_build_object('report_id',e->'data_error_report_id')),'[]')
  into result from jsonb_array_elements(result) e;
 end if;
 return result;
end$$;
revoke select on public.cases from authenticated;
create function public.ai_cases() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('case_id',c.case_id,'source_id',c.source_id,
   'summary',c.summary-array['user_id','student_id','owner_id']) order by c.case_id),'[]')
 from public.cases c join public.sources s using(source_id)
 where eeon_internal.has_role('student') and eeon_internal.eligible(auth.uid(),'profile') and not c.synthetic
   and s.source_mode='file' and not exists(
     select from public.cases own where auth.uid()::text in (own.summary->>'user_id',own.summary->>'student_id',own.summary->>'owner_id')
     and (own.summary-array['user_id','student_id','owner_id','external_id','source_url','collected_on','source_updated_on','version'])=
         (c.summary-array['user_id','student_id','owner_id','external_id','source_url','collected_on','source_updated_on','version']))
   and not (auth.uid()::text=any(array[coalesce(c.summary->>'user_id',''),coalesce(c.summary->>'student_id',''),coalesce(c.summary->>'owner_id','')]))
$$;
alter table public.recommendations add column request_id uuid;
create unique index recommendation_request on public.recommendations(user_id,request_id);
create policy current_consent on public.recommendations as restrictive to authenticated using(eeon_internal.profile_allowed(auth.uid()));
create function public.save_recommendation(rid uuid,task text,items jsonb,model_name text) returns boolean
language plpgsql security definer set search_path='' as $$
declare rec uuid; item jsonb; src uuid; c uuid; o uuid; r uuid;
begin
 if not eeon_internal.has_role('student') or not eeon_internal.eligible(auth.uid(),'profile') then raise exception 'forbidden';end if;
 if rid is null or task not in ('recommendations','consultations') or model_name not in ('rules','openai/gpt-5.4-mini')
    or model_name is null or task is null or jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items)>40 then raise exception 'invalid_input';end if;
 if model_name<>'rules' and not exists(select from public.ai_usage_logs u where u.request_id=rid and u.user_id=auth.uid()
    and u.model=model_name and u.operation_id=rid) then raise exception 'forbidden';end if;
 insert into public.recommendations(user_id,request_id,model,kind) values(auth.uid(),rid,model_name,task)
 on conflict(user_id,request_id) do nothing returning recommendation_id into rec;
 if rec is null then return true;end if;
 for item in select value from jsonb_array_elements(items) loop
  src:=(item->>'source_id')::uuid;c:=(item->>'case_id')::uuid;o:=(item->>'opportunity_id')::uuid;r:=(item->>'resource_id')::uuid;
  if src is null or num_nonnulls(c,o,r)<>1 or not (
     exists(select from public.cases where case_id=c and source_id=src and not synthetic)
     or exists(select from public.opportunities where opportunity_id=o and source_id=src and not review_required)
     or exists(select from public.resources where resource_id=r and source_id=src))
  then raise exception 'invalid_input';end if;
  insert into public.recommendation_items(recommendation_id,source_id,case_id,opportunity_id,resource_id,slot,weight)
  values(rec,src,c,o,r,(item->>'slot')::int,(item->>'weight')::numeric);
 end loop;
 return true;
end$$;

-- Only an explicitly licensed, current public source can enter the vector index.
alter table public.documents add column source_digest text;
create unique index document_revision on public.documents(source_id,source_digest);
create function eeon_internal.catalog_document() returns trigger language plpgsql security definer set search_path='' as $$
declare content text;
begin
 if new.snapshot->>'embedding_allowed'='true' and new.source_mode in ('file','api')
   and new.dataset_id<>'cases' and coalesce(new.snapshot->>'review','false')='false' then
  content:=trim(concat_ws(' ',new.snapshot->>'title',new.snapshot->>'subject',new.snapshot->>'description',
    new.snapshot->>'eligibility',new.snapshot->>'benefit',new.snapshot->>'school',new.snapshot->>'major',new.snapshot->>'criterion'));
  if content<>'' then
   insert into public.documents(source_id,version,body,embedding_allowed,source_digest)
   values(new.source_id,new.version,content,true,new.digest) on conflict(source_id,source_digest) do nothing;
  end if;
 end if;
 return new;
end$$;
create trigger approved_document after insert or update of digest on public.sources
 for each row execute function eeon_internal.catalog_document();

create table eeon_internal.chunk_links(
 document_id uuid not null references public.documents,chunk_id uuid not null references public.chunks,
 part int not null check(part>=0),model text not null,dimensions int not null,created_at timestamptz not null default now(),
 primary key(document_id,part,model,dimensions));
alter table eeon_internal.chunk_links enable row level security;
revoke all on eeon_internal.chunk_links from anon,authenticated,public;
create index chunk_references on eeon_internal.chunk_links(chunk_id);
create function eeon_internal.current_documents() returns setof public.documents language sql stable security definer set search_path='' as $$
 select d.* from public.documents d join public.sources s using(source_id)
 where d.embedding_allowed and d.source_digest=s.digest and d.version=s.version and s.snapshot->>'embedding_allowed'='true'
   and s.source_mode in ('api','file') and (exists(select from public.resources r where r.source_id=d.source_id)
   or exists(select from public.admission_rules a where a.source_id=d.source_id)
   or exists(select from public.opportunities o where o.source_id=d.source_id and not o.review_required))
$$;
create function public.ai_documents(offset_n int) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(q),'[]') from (
  select d.document_id,d.source_id,d.version,p as position,substr(d.body,p*800+1,800) as body
  from eeon_internal.current_documents() d cross join lateral generate_series(0,(length(d.body)-1)/800) p
  where eeon_internal.has_role('admin') order by d.document_id,p limit 10 offset greatest(0,offset_n)) q
$$;
-- The vector type/operator are resolved at creation time (extension schema from 0001).
create function eeon_internal.vector_value(v text) returns vector language sql immutable strict set search_path=''
 return v::vector;
create function public.ai_link_chunk(doc uuid,revision text,part int,model_name text,dims int,digest text,embedding_text text,expected_body text)
returns boolean language plpgsql security definer set search_path='' as $$
declare d public.documents; cid uuid;
begin
 if not eeon_internal.has_role('admin') then raise exception 'forbidden';end if;
 select * into strict d from eeon_internal.current_documents() where document_id=doc and version=revision;
 if model_name<>'openai/text-embedding-3-small' or dims<>1536 or part<0 or expected_body='' or
   substr(d.body,part*800+1,800) is distinct from expected_body or
   digest is distinct from encode(sha256(convert_to(normalize(expected_body,NFC),'UTF8')),'hex') then raise exception 'invalid_input';end if;
 if embedding_text is not null then
   insert into public.chunks(document_id,source_id,version,body,model,dimensions,content_hash,embedding)
    values(doc,d.source_id,revision,expected_body,model_name,dims,digest,eeon_internal.vector_value(embedding_text))
    on conflict(model,dimensions,content_hash) do nothing;
 end if;
 select chunk_id into cid from public.chunks c where c.model=model_name and c.dimensions=dims and c.content_hash=digest and c.embedding is not null;
 if not found then return false;end if;
 insert into eeon_internal.chunk_links values(doc,cid,part,model_name,dims,now()) on conflict do nothing;
 return true;
end$$;
create function eeon_internal.filtered_chunks(allowed_ids uuid[],model_name text,dims int,school_grade int,area text)
returns table(source_id uuid,body text,version text,embedding vector,chunk_id uuid) language sql stable security definer set search_path='' as $$
 select d.source_id,substr(d.body,l.part*800+1,800),d.version,c.embedding,c.chunk_id
 from eeon_internal.current_documents() d join eeon_internal.chunk_links l using(document_id) join public.chunks c using(chunk_id)
 where d.source_id=any(allowed_ids) and l.model=model_name and l.dimensions=dims and c.model=l.model and c.dimensions=l.dimensions
  and eeon_internal.has_role('student') and eeon_internal.eligible(auth.uid(),'profile')
  and (exists(select from public.resources r where r.source_id=d.source_id and r.kind<>'지역집계'
       and (r.kind<>'기관' or coalesce(r.metadata->>'region','')='' or exists(
         select from unnest(string_to_array(r.metadata->>'region','|')) a where a='전국' or (a<>'' and (a=area or left(area,length(a)+1)=a||' ')))))
    or exists(select from public.admission_rules a where a.source_id=d.source_id)
    or d.source_id in (select o.source_id from eeon_internal.candidate_rows(school_grade,area) o))
$$;
create function public.ai_vector_ready(allowed_ids uuid[],model_name text,dims int,school_grade int,area text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from eeon_internal.filtered_chunks(allowed_ids,model_name,dims,school_grade,area))
$$;
create function public.ai_search(allowed_ids uuid[],model_name text,dims int,school_grade int,area text,query_vector text)
returns jsonb language sql stable security definer set search_path='' begin atomic
 select coalesce(jsonb_agg(jsonb_build_object('source_id',v.source_id,'body',v.body,'version',v.version) order by v.distance,v.chunk_id),'[]')
 from (select f.source_id,f.body,f.version,f.chunk_id,f.embedding <=> query_vector::vector as distance
       from eeon_internal.filtered_chunks(allowed_ids,model_name,dims,school_grade,area) f
       where vector_dims(query_vector::vector)=dims order by distance,f.chunk_id limit 12) v;
end;
revoke execute on function eeon_internal.current_documents(),eeon_internal.filtered_chunks(uuid[],text,int,int,text),
 eeon_internal.vector_value(text),eeon_internal.candidate_rows(int,text),eeon_internal.catalog_document() from public,anon,authenticated;
do $$declare fn regprocedure;begin
 foreach fn in array array['public.ai_candidates(int,text,int,int)','public.ai_cases()','public.support_action(jsonb)',
 'public.save_recommendation(uuid,text,jsonb,text)','public.ai_documents(int)','public.ai_link_chunk(uuid,text,int,text,int,text,text,text)',
 'public.ai_vector_ready(uuid[],text,int,int,text)','public.ai_search(uuid[],text,int,int,text,text)']::regprocedure[] loop
  execute format('revoke all on function %s from public,anon,authenticated',fn);
  execute format('grant execute on function %s to authenticated',fn);
 end loop;
end$$;
-- 01.06: share only the activity identifier, never mentor certification or incentive details.
create function eeon_internal.lesson_activity_id(lid uuid) returns uuid language sql stable security definer set search_path='' as $$
 select activity_id from public.mentor_activities where lesson_id=lid and eeon_internal.can_lesson(lid,'completed')
$$;
revoke all on function eeon_internal.lesson_activity_id(uuid) from public,anon;
grant execute on function eeon_internal.lesson_activity_id(uuid) to authenticated;
create or replace function public.match_detail(mid uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select to_jsonb(m)||jsonb_build_object('lesson_id',l.lesson_id,'history',
 coalesce((select jsonb_agg(h order by h.created_at,h.event_id) from public.match_history h where h.match_id=mid),'[]'),
 'work',coalesce((select jsonb_agg(jsonb_build_object('assignment_id',a.assignment_id,'title',a.title,
   'submission_id',s.submission_id,'feedback_id',f.feedback_id,'score',f.score,
   'activity_id',eeon_internal.lesson_activity_id(a.lesson_id)) order by a.assignment_id,s.submission_id)
 from public.assignments a left join public.submissions s using(assignment_id,lesson_id)
 left join public.feedback f using(submission_id,lesson_id) where a.lesson_id=l.lesson_id),'[]'))
 from public.matches m left join public.lessons l using(match_id) where m.match_id=mid
$$;
