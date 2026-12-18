-- Disposable empty test project with all 15 migrations. All rows rolled back.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id) select ('40000000-0000-4000-8000-00000000000'||i)::uuid from generate_series(1,4)i;
insert into public.profiles(user_id,role,age_band,age_checked_at,age_recheck_at,member_data)
select ('40000000-0000-4000-8000-00000000000'||i)::uuid,(array['student','student','mentor','admin'])[i],'14plus',now(),now()+interval '1 day','{"region":"가상시"}' from generate_series(1,4)i;
insert into public.mentor_profiles(mentor_id,verification_status,subjects,teaching_style,weekly_slots)
values('40000000-0000-4000-8000-000000000003','verified',array['수학'],'온라인','[{"day":"화","start":"17:00","end":"20:00"}]');
insert into public.consents(user_id,purpose,version) select user_id,scope,'v1' from public.profiles cross join (values('lesson'),('profile')) scopes(scope)
 where user_id::text like '40000000-0000-4000-8000-00000000000%';
insert into public.identity_checks(user_id,environment,verification_method,status,verified_at,expires_at,provider_ref)
 select user_id,'production','provider_live','verified',now(),now()+interval '1 day','fixture-'||user_id::text from public.profiles
 where user_id::text like '40000000-0000-4000-8000-00000000000%';
set local role authenticated;
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000001';
do $$begin
 if has_function_privilege(current_user,'public.base_meeting_action(jsonb)','execute') or has_function_privilege(current_user,'public.catalog_job(uuid,text)','execute') or has_function_privilege(current_user,'public.base_lesson_action(jsonb)','execute') then raise exception 'unsafe grant';end if;
 begin perform public.operator_action('{"op":"members"}');raise exception 'admin leak';
 exception when raise_exception then if sqlerrm<>'not_found' then raise;end if;end;
end$$;
do $$begin
 if not public.mentor_directory() @> '[{"mentor_id":"40000000-0000-4000-8000-000000000003"}]'::jsonb then raise exception 'mentor not found';end if;
end$$;
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000004';
select public.operator_action('{"op":"member","id":"40000000-0000-4000-8000-000000000003","action":"limit"}');
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000001';
do $$begin
 if public.mentor_directory() @> '[{"mentor_id":"40000000-0000-4000-8000-000000000003"}]'::jsonb
 or exists(select mentor_id from public.mentor_profiles where mentor_id='40000000-0000-4000-8000-000000000003') then raise exception 'suspended mentor visible';end if;
end$$;
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000004';
select public.operator_action('{"op":"member","id":"40000000-0000-4000-8000-000000000003","action":"release"}');
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000001';
select public.meeting_action('{"op":"request","mentor_id":"40000000-0000-4000-8000-000000000003","subject":"수학","lesson_type":"online","starts_at":"2030-01-01T09:00:00Z","ends_at":"2030-01-01T10:00:00Z","request":"복습"}')->>'match_id' mid \gset
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000003';
select public.transition_match(:'mid','accept');
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000004';
select public.transition_match(:'mid','approve')->>'lesson_id' lid \gset
select public.operator_action('{"op":"dashboard","start":"2000-01-01","end":"2099-12-31","region":""}');
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000003';
select public.lesson_action(jsonb_build_object('op','presence','lid',:'lid','state','enter'));
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000001';
select public.lesson_action(jsonb_build_object('op','presence','lid',:'lid','state','enter'));
select public.lesson_action(jsonb_build_object('op','presence','lid',:'lid','state','leave'));
reset role;
do $$begin
 if not exists(select 1 from public.lessons l join eeon_internal.room_members r using(lesson_id)
   where r.user_id='40000000-0000-4000-8000-000000000003' and first_entry is not null and last_exit is null) then raise exception 'room ended too soon';end if;
end$$;
set local role authenticated;
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000003';
select public.lesson_action(jsonb_build_object('op','presence','lid',:'lid','state','leave'));
select public.lesson_action(jsonb_build_object('op','assign','lid',:'lid','title','연습','due_at','2030-01-02T01:00:00Z'))->>'assignment_id' aid \gset
select public.transition_match(:'mid','complete');
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000001';
select public.lesson_action(jsonb_build_object('op','submit','lid',:'lid','id',:'aid','body','풀이'))->>'submission_id' sid \gset
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000003';
select public.lesson_action(jsonb_build_object('op','grade','lid',:'lid','submission_id',:'sid','body','연습','understanding','이해','score',75))->>'feedback_id' fid \gset
select public.lesson_action(jsonb_build_object('op','grade','lid',:'lid','id',:'fid','revision',1,'body','보충','understanding','응용','score',73));
select public.social_action(jsonb_build_object('op','submit','lesson_id',:'lid','kind','과외'))->>'activity_id' act \gset
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000004';
select public.social_action(jsonb_build_object('op','certify','id',:'act'));
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000002';
do $$begin if exists(select from public.feedback) or exists(select from public.assignments) then raise exception 'unrelated party';end if;end$$;
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000001';
do $$declare a jsonb:=public.lesson_action('{"op":"scores"}');begin
 if jsonb_array_length(a)<>1 or a->0->>'score' is distinct from '73' then raise exception 'bad grades';end if;
end$$;
rollback;
