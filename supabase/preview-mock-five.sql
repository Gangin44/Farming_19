-- Optional. Only the exact 2 + 2 + 1 fixture from preview-only.sql is accepted.
-- Never create an Auth user, a real identity, a consent, or a mentor approval.
begin;
do $$
begin
 if not exists(select from eeon_internal.preview_mock_config)
    or (select count(*) from public.profiles)<>5
    or (select count(*) from public.profiles where role='student')<>2
    or (select count(*) from public.profiles where role='mentor')<>2
    or (select count(*) from public.profiles where role='admin')<>1
    or exists(select from public.profiles p join auth.users u on u.id=p.user_id
       where not p.test_allowed or p.environment<>'test_only' or u.email_confirmed_at is null)
 then raise exception 'five confirmed synthetic accounts required';end if;
end $$;
insert into eeon_internal.preview_mock_checks(user_id,age_band,checked_at,expires_at)
 select user_id,'14plus',now(),now()+interval '168 hours' from public.profiles
 on conflict(user_id) do update set age_band=excluded.age_band,checked_at=excluded.checked_at,expires_at=excluded.expires_at;
commit;
select p.role,count(*) as mock_accounts,min(m.expires_at) as valid_until
 from public.profiles p join eeon_internal.preview_mock_checks m using(user_id) group by p.role;
