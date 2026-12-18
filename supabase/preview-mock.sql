-- Isolated Preview DB only, after 0001..0016 and preview-only.sql.
-- Running this again rotates PREVIEW_MOCK_KEY. Copy the single returned value
-- directly to Vercel Preview. Do not commit the result or put it in a client.
begin;
do $$
begin
 if to_regprocedure('public.preview_session_ready()') is null
    or not exists(select from public.profiles)
    or exists(select from public.profiles where environment<>'test_only' or not test_allowed)
 then raise exception 'run preview-only.sql in an isolated test project first'; end if;
end $$;

create table if not exists eeon_internal.preview_mock_config(
 singleton boolean primary key default true check(singleton), key_hash bytea not null
);
create table if not exists eeon_internal.preview_mock_checks(
 user_id uuid primary key references public.profiles(user_id) on delete cascade,
 age_band text not null check(age_band in ('under14','14plus')),
 checked_at timestamptz not null, expires_at timestamptz not null,
 check(checked_at<expires_at and expires_at<=checked_at+interval '168 hours')
);
alter table eeon_internal.preview_mock_config enable row level security;
alter table eeon_internal.preview_mock_checks enable row level security;
revoke all on eeon_internal.preview_mock_config,eeon_internal.preview_mock_checks from public,anon,authenticated,service_role;

-- Bearer authentication alone never activates mock reads or writes.
create or replace function public.preview_mock_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(current_setting('eeon.isolated_test',true)='on',false)
   and exists(select from public.profiles where user_id=auth.uid() and environment='test_only' and test_allowed)
   and not exists(select from public.profiles where environment<>'test_only')
   and exists(select from eeon_internal.preview_mock_config
     where key_hash=sha256(convert_to(nullif(current_setting('request.headers',true),'')::jsonb->>'x-eeon-preview-key','UTF8')))
$$;

-- Preserve the installed provider and consent checks, including when mock is off.
do $$
begin
 if to_regprocedure('eeon_internal.provider_eligible(uuid,text)') is null then
   alter function eeon_internal.eligible(uuid,text) rename to provider_eligible;
   alter function public.my_account() set schema eeon_internal;
   alter function eeon_internal.my_account() rename to provider_account;
 end if;
end $$;
revoke all on function eeon_internal.provider_eligible(uuid,text),eeon_internal.provider_account() from public,anon,authenticated;

create or replace function eeon_internal.eligible(uid uuid,p text) returns boolean
language sql stable security definer set search_path='' as $$
 select case when public.preview_mock_ready() then exists(
   select from public.profiles u join eeon_internal.preview_mock_checks m using(user_id)
    join public.consents c using(user_id)
   where u.user_id=uid and u.environment='test_only' and u.test_allowed
    and u.role in ('student','mentor') and m.checked_at<=now() and m.expires_at>now()
    and c.version='v1' and c.purpose=p and c.created_at<=now() and c.revoked_at is null
    and (m.age_band='14plus' or (m.age_band='under14' and c.guardian_verified_at between c.created_at and now())))
 else eeon_internal.provider_eligible(uid,p) end
$$;
revoke all on function eeon_internal.eligible(uuid,text) from public,anon,authenticated;

create or replace function public.my_account() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare a jsonb:=eeon_internal.provider_account(); m eeon_internal.preview_mock_checks;
begin
 if not public.preview_mock_ready() or a is null then return a; end if;
 select * into m from eeon_internal.preview_mock_checks
  where user_id=auth.uid() and checked_at<=now() and expires_at>now();
 return a||jsonb_build_object('method',case when m.user_id is not null then 'demo_mock' end,
  'age_band',coalesce(m.age_band,'unknown'),'age_recheck_at',m.expires_at);
end $$;

create or replace function public.preview_mock_identity(band text,expiry timestamptz) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not public.preview_mock_ready() or not exists(select from public.profiles
    where user_id=auth.uid() and role in ('student','mentor') and environment='test_only' and test_allowed)
 then raise exception 'forbidden'; end if;
 if band is null or band not in ('14plus','under14') or expiry is null
    or expiry<=now() or expiry>now()+interval '168 hours 1 minute' then raise exception 'invalid_input'; end if;
 insert into eeon_internal.preview_mock_checks(user_id,age_band,checked_at,expires_at)
 values(auth.uid(),band,now(),least(expiry,now()+interval '168 hours'))
 on conflict(user_id) do update set age_band=excluded.age_band,checked_at=excluded.checked_at,expires_at=excluded.expires_at;
 return true;
end $$;
revoke all on function public.my_account(),public.preview_mock_ready(),public.preview_mock_identity(text,timestamptz)
 from public,anon,authenticated,service_role;
grant execute on function public.my_account(),public.preview_mock_ready(),public.preview_mock_identity(text,timestamptz)
 to authenticated;
notify pgrst,'reload schema';
commit;

-- Keep the single-result query last for the Supabase SQL Editor.
with generated as materialized (
 select replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','') as k
), saved as (
 insert into eeon_internal.preview_mock_config(singleton,key_hash)
 select true,sha256(convert_to(k,'UTF8')) from generated
 on conflict(singleton) do update set key_hash=excluded.key_hash returning singleton
)
select k as "PREVIEW_MOCK_KEY" from generated,saved;
