-- 시연 전용 프로젝트에서만 사용하세요. 공개 가입을 끄고 Authentication → Users에 가상 계정 5개를 먼저 만드세요.
-- SQL Editor에서 아래 5줄의 null만 각 계정의 'User UID'로 바꾸고 파일 전체를 실행하세요.
-- 입력 형태 예시  student_id uuid:='11111111-1111-4111-8111-111111111111';
-- 예시 번호는 사용하지 마세요. UID를 채운 파일을 저장소에 올리지 마세요.
-- 기존 3인 시연만 사용할 때는 마지막 두 줄의 null을 유지하세요.
begin;
do $$
declare
  student_id      uuid:=null; -- 학생 A
  mentor_id_input uuid:=null; -- 멘토 M
  admin_id        uuid:=null; -- 운영자 O
  student_b       uuid:=null; -- 학생 B
  mentor_b        uuid:=null; -- 멘토 N
  member record;
  invited uuid[];
begin
 invited:=array_remove(array[student_id,mentor_id_input,admin_id,student_b,mentor_b],null);
 if student_id is null or mentor_id_input is null or admin_id is null or (student_b is null)<>(mentor_b is null)
 then raise exception 'UID_MISSING: 3 or 5 distinct confirmed invitations required';end if;
 if (select count(distinct id) from unnest(invited) i(id))<>cardinality(invited)
 then raise exception 'UID_DUPLICATE: use a different Auth UID for each slot';end if;
 if (select count(*) from auth.users where id=any(invited))<>cardinality(invited)
 then raise exception 'AUTH_NOT_FOUND: verify the project and Auth UIDs';end if;
 if exists(select from auth.users where id=any(invited) and email_confirmed_at is null)
 then raise exception 'EMAIL_UNCONFIRMED: confirm the synthetic users in Auth first';end if;
 if exists(select from public.profiles where environment<>'test_only')
    or exists(select from public.identity_checks where verification_method='provider_live')
 then raise exception 'PRODUCTION_PROFILE_OR_LIVE_CHECK: isolated project required';end if;
 if exists(select from public.profiles where not test_allowed or not (user_id=any(invited)))
 then raise exception 'OTHER_PROFILES: check existing invitations and UIDs';end if;
 for member in select * from (values(student_id,'student'),(mentor_id_input,'mentor'),(admin_id,'admin'),
   (student_b,'student'),(mentor_b,'mentor')) x(uid,kind) where uid is not null loop
  insert into public.profiles(user_id,role,environment,test_allowed) values(member.uid,member.kind,'test_only',true)
   on conflict(user_id) do nothing;
  if not exists(select from public.profiles where user_id=member.uid and role=member.kind and test_allowed and environment='test_only')
   then raise exception 'ROLE_MISMATCH: existing profile has a different role';end if;
 end loop;
 insert into public.mentor_profiles(mentor_id) select user_id from public.profiles where role='mentor' and user_id=any(invited) on conflict do nothing;
end$$;
-- No identity, consent, age or mentor approval is seeded. No production enrollment on the test project.
revoke execute on function public.register_member(text) from authenticated;
alter role authenticated set eeon.isolated_test='on';
alter role service_role set eeon.isolated_test='on';
create or replace function public.preview_session_ready() returns boolean
language sql stable security invoker set search_path='' as $$
 select coalesce(current_setting('eeon.isolated_test',true)='on',false) and
  (current_user='service_role' or (current_user='authenticated' and exists(
    select from public.profiles where user_id=auth.uid() and environment='test_only' and test_allowed)))
$$;
revoke all on function public.preview_session_ready() from public,anon;
grant execute on function public.preview_session_ready() to authenticated,service_role;
notify pgrst,'reload config';
notify pgrst,'reload schema';
commit;
