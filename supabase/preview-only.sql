-- ISOLATED TEST PROJECT ONLY. Disable public signups before running.
-- Replace NULLs locally with the three invited, confirmed Auth UUIDs. Never commit them.
begin;
do $$
declare student_id uuid:=null; mentor_id_input uuid:=null; admin_id uuid:=null;
        member record;
begin
 if (select count(distinct id) from auth.users where id in (student_id,mentor_id_input,admin_id)
     and email_confirmed_at is not null)<>3 or exists(select from public.profiles where environment<>'test_only')
 then raise exception 'isolated project and three confirmed invitations required';end if;
 for member in select * from (values(student_id,'student'),(mentor_id_input,'mentor'),(admin_id,'admin')) x(uid,kind) loop
  insert into public.profiles(user_id,role,environment,test_allowed) values(member.uid,member.kind,'test_only',true)
   on conflict(user_id) do nothing;
  if not exists(select from public.profiles where user_id=member.uid and role=member.kind and test_allowed and environment='test_only')
   then raise exception 'existing profile mismatch';end if;
 end loop;
 insert into public.mentor_profiles(mentor_id) values(mentor_id_input) on conflict do nothing;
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