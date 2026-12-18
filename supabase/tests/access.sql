-- Disposable Supabase project only, after review.sql. No persistent fixtures.
\set ON_ERROR_STOP on
begin;
do $$begin
 if exists(select from eeon_internal.manifest join pg_class on oid=name where not relrowsecurity) then raise exception 'missing RLS';end if;
end$$;
insert into auth.users(id) select ('20000000-0000-4000-8000-00000000000'||i)::uuid from generate_series(1,5) i;
insert into profiles(user_id,role,age_band,age_checked_at,age_recheck_at)
select ('20000000-0000-4000-8000-00000000000'||i)::uuid,(array['student','student','mentor','mentor','admin'])[i],'14plus',now(),now()+interval '1 day' from generate_series(1,5) i;
insert into student_records(record_id,student_id,goal,share_goal) values
 ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','A',true),
 ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','B',false);
insert into mentor_profiles(mentor_id,verification_status) values('20000000-0000-4000-8000-000000000003','verified'),('20000000-0000-4000-8000-000000000004','pending');
insert into availability(mentor_id,starts_at,ends_at) values('20000000-0000-4000-8000-000000000003',now(),now()+interval '3 hours');
insert into consents(user_id,purpose,version) values ('20000000-0000-4000-8000-000000000001','profile','v1');
insert into identity_checks(user_id,environment,verification_method,status,verified_at,expires_at,provider_ref)
values('20000000-0000-4000-8000-000000000001','production','provider_live','verified',now(),now()+interval '1 day','fixture-profile');
set local role authenticated;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000001';
do $$declare b uuid:='20000000-0000-4000-8000-000000000002';begin
 if current_user<>'authenticated' or auth.uid() is distinct from '20000000-0000-4000-8000-000000000001'::uuid
    or not row_security_active('public.student_records') or not eeon_internal.has_role('student') then raise exception 'wrong test role';end if;
 if not exists(select from public.student_records where record_id='30000000-0000-4000-8000-000000000001' and student_id=auth.uid() and goal='A') then raise exception 'self hidden';end if;
 if (select count(*) from public.student_records)<>1 or exists(select from public.student_records where student_id=b) then raise exception 'read leak';end if;
 update public.student_records set goal='bad' where student_id=b;if found then raise exception 'update leak';end if;
 delete from public.student_records where student_id=b;if found then raise exception 'delete leak';end if;
 begin insert into public.student_records(student_id,goal) values(b,'bad');raise exception 'insert leak';exception when insufficient_privilege then null;end;
 begin update public.profiles set role='admin' where user_id=auth.uid();raise exception 'role write';exception when insufficient_privilege then null;end;
 if exists(select mentor_id from public.mentor_profiles where verification_status='pending') then raise exception 'pending mentor';end if;
end$$;
-- 0011 limits creation to the validated scheduling RPC. Here we seed only the legacy pending row.
select has_function_privilege(current_user,'public.request_match(uuid,text,text,timestamptz,timestamptz)','execute') as legacy \gset
\if :legacy
select public.request_match('20000000-0000-4000-8000-000000000003','math','online',now(),now()+interval '1 hour') as mid \gset
\else
reset role;
insert into public.matches(student_id,mentor_id,subject,lesson_type,starts_at,ends_at)
values('20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000003','math','online',now(),now()+interval '1 hour') returning match_id mid \gset
set local role authenticated;
\endif
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000003';
select public.transition_match(:'mid','accept');
do $$begin
 if exists(select from public.student_records) or exists(select from public.lessons) then raise exception 'before approval';end if;
end$$;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000005';
select public.transition_match(:'mid','approve');
reset role;
insert into consents(user_id,purpose,version)
select user_id,purpose,'v1' from profiles cross join (values('lesson'),('share_goal')) purposes(purpose)
where user_id in ('20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000003');
insert into identity_checks(user_id,environment,verification_method,status,verified_at,expires_at,provider_ref)
select user_id,'production','provider_live','verified',now(),now()+interval '1 day','fixture-'||user_id::text from profiles
where user_id in ('20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000003');
set local role authenticated;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000003';
do $$declare mid uuid;begin
 select match_id into strict mid from public.matches where student_id='20000000-0000-4000-8000-000000000001';
 if public.shared_goal('30000000-0000-4000-8000-000000000001',mid) is distinct from '{"goal":"A"}'::jsonb then raise exception 'share';end if;
 if exists(select from public.student_records) then raise exception 'raw record';end if;
 perform public.transition_match(mid,'cancel');
 if public.shared_goal('30000000-0000-4000-8000-000000000001',mid) is not null then raise exception 'cancel';end if;
end$$;
reset role;
do $$begin
 if (select count(*) from public.student_records where student_id='20000000-0000-4000-8000-000000000002')<>1 or not exists(select from public.student_records where record_id='30000000-0000-4000-8000-000000000002' and goal='B' and not share_goal and details='{}'::jsonb) then raise exception 'B changed';end if;
end$$;
rollback;