-- 02: execute after 0001..0005 in one transaction. No auth metadata used for authorization.
alter table public.profiles add column member_data jsonb;
alter table public.mentor_profiles add column intro text,add column teaching_style text,add column weekly_slots jsonb;
revoke update(major,subjects,experience,evidence_ref) on public.mentor_profiles from authenticated;
revoke select on public.profiles from authenticated;
grant select(user_id,role,display_name,age_band,age_checked_at,age_recheck_at,environment,test_allowed,created_at) on public.profiles to authenticated;
create table eeon_internal.guardian_evidence(
 evidence_id uuid primary key default gen_random_uuid(),consent_id uuid unique not null references public.consents,
 child_id uuid not null references public.profiles,provider_ref text unique not null,verified_at timestamptz not null,
 expires_at timestamptz not null,used_at timestamptz,created_at timestamptz not null default now());
alter table eeon_internal.guardian_evidence enable row level security;
revoke all on eeon_internal.guardian_evidence from anon,authenticated,public;

create or replace function eeon_internal.eligible(uid uuid,p text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.profiles u join public.consents c using(user_id) join public.identity_checks i using(user_id)
 where u.user_id=uid and u.age_checked_at<=now() and u.age_recheck_at>now() and c.purpose=p and c.version='v1' and c.revoked_at is null
 and (u.age_band='14plus' or (u.age_band='under14' and c.guardian_verified_at between c.created_at and now()))
 and i.status='verified' and i.verified_at<=now() and i.expires_at>now() and i.provider_ref is not null and i.environment=u.environment
 and ((u.environment='production' and i.verification_method='provider_live') or
 (u.environment='test_only' and u.test_allowed and i.verification_method='provider_test' and current_setting('eeon.isolated_test',true)='on')))
$$;

create function public.register_member(kind text) returns boolean language plpgsql security definer set search_path='' as $$begin
 if auth.uid() is null or kind not in ('student','mentor') then raise exception 'forbidden';end if;
 insert into public.profiles(user_id,role) values(auth.uid(),kind);
 if kind='mentor' then insert into public.mentor_profiles(mentor_id) values(auth.uid());end if;
 insert into public.consents(user_id,purpose,version) values(auth.uid(),'profile','v1');return true;
end$$;

create function public.attest_identity(uid uuid,ref text,method text,band text,expiry timestamptz) returns boolean language plpgsql security definer set search_path='' as $$
declare u public.profiles;begin
 select * into strict u from public.profiles where user_id=uid for update;
 if expiry<=now() or expiry>now()+interval '366 days' or band not in ('under14','14plus') or ref is null or not coalesce(
 (method='provider_live' and u.environment='production') or (method='provider_test' and u.environment='test_only' and u.test_allowed and current_setting('eeon.isolated_test',true)='on'),false) then raise exception 'forbidden';end if;
 update public.identity_checks set status='superseded' where user_id=uid and status='verified' and verification_method in ('provider_live','provider_test');
 insert into public.identity_checks(user_id,environment,verification_method,status,verified_at,expires_at,provider_ref) values(uid,u.environment,method,'verified',now(),expiry,ref);
 update public.profiles set age_band=band,age_checked_at=now(),age_recheck_at=expiry where user_id=uid;return true;
end$$;
revoke all on function public.attest_identity(uuid,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.attest_identity(uuid,text,text,text,timestamptz) to service_role;

create function public.member_consent(op text,scope_name text) returns boolean language plpgsql security definer set search_path='' as $$
declare c public.consents;u public.profiles;at_time timestamptz;begin
 select * into strict u from public.profiles where user_id=auth.uid() for update;
 if scope_name not in ('profile','share_goal','lesson') then raise exception 'invalid_input';end if;
 select * into c from public.consents where user_id=u.user_id and purpose=scope_name and revoked_at is null for update;
 if op='consents' and c.consent_id is null then insert into public.consents(user_id,purpose,version) values(u.user_id,scope_name,'v1');
 elsif op='withdraw_consent' and c.consent_id is not null then update public.consents set revoked_at=now() where consent_id=c.consent_id;
 elsif op='verify_guardian' and u.age_band='under14' and u.age_recheck_at>now() then
  update eeon_internal.guardian_evidence set used_at=now() where consent_id=c.consent_id and child_id=u.user_id and used_at is null and verified_at between c.created_at and now() and expires_at>now() returning verified_at into at_time;
  if not found then raise exception 'forbidden';end if;
  update public.consents set guardian_verified_at=at_time where consent_id=c.consent_id;
 else raise exception 'invalid_state';end if;return true;
end$$;

create function public.my_account() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('user_id',p.user_id,'role',p.role,'profile',case when eeon_internal.eligible(p.user_id,'profile') then p.member_data end,
 'verification_status',m.verification_status,'age_band',case when p.age_recheck_at>now() then p.age_band else 'unknown' end,'age_recheck_at',p.age_recheck_at,
 'method',(select i.verification_method from public.identity_checks i where i.user_id=p.user_id and i.environment=p.environment and i.status='verified' and i.verified_at<=now() and i.expires_at>now()
 and (i.verification_method='admin_verified' or (p.environment='production' and i.verification_method='provider_live') or (p.environment='test_only' and p.test_allowed and i.verification_method='provider_test' and current_setting('eeon.isolated_test',true)='on')) order by (i.verification_method='admin_verified'),i.verified_at desc limit 1),
 'history',coalesce((select jsonb_agg(jsonb_build_object('purpose',purpose,'version',version,'created_at',created_at,'revoked_at',revoked_at,'guardian_verified_at',guardian_verified_at) order by created_at desc) from public.consents where user_id=p.user_id),'[]'),
 'allowed',array(select scope from unnest(array['profile','lesson','share_goal']) scope where eeon_internal.eligible(p.user_id,scope)))
 from public.profiles p left join public.mentor_profiles m on m.mentor_id=p.user_id where p.user_id=auth.uid()
$$;

create function public.save_member(payload jsonb) returns boolean language plpgsql security definer set search_path='' as $$
declare u public.profiles;keys text[];s jsonb;begin
 select * into strict u from public.profiles where user_id=auth.uid() for update;
 if not eeon_internal.eligible(u.user_id,'profile') or u.role='admin' then raise exception 'forbidden';end if;
 keys:=case when u.role='student' then array['grade','region','interests','achievement','goal','needs'] else array['major','subjects','experience','intro','style'] end;
 if payload is null or jsonb_typeof(payload)<>'object' or exists(select from unnest(keys) k where jsonb_typeof(payload->k) is distinct from 'string' or length(trim(payload->>k))>200 or (k<>'needs' and trim(payload->>k)='')) then raise exception 'invalid_input';end if;
 if u.role='mentor' then
  keys:=keys||array['slots'];
  if payload->>'style' not in ('온라인','대면','온라인·대면') or jsonb_typeof(payload->'slots') is distinct from 'array' or jsonb_array_length(payload->'slots') not between 1 and 7 then raise exception 'invalid_input';end if;
  if (select count(distinct v->>'day') from jsonb_array_elements(payload->'slots') v)<>jsonb_array_length(payload->'slots') then raise exception 'invalid_input';end if;
  for s in select value from jsonb_array_elements(payload->'slots') loop
   if not (s ?& array['day','start','end']) or s-array['day','start','end']<>'{}'::jsonb or s->>'day' not in ('월','화','수','목','금','토','일') or not coalesce((s->>'start')~'^([01][0-9]|2[0-3]):[0-5][0-9]$' and (s->>'end')~'^([01][0-9]|2[0-3]):[0-5][0-9]$' and (s->>'start')<(s->>'end'),false) then raise exception 'invalid_input';end if;
  end loop;
  update public.mentor_profiles set major=payload->>'major',subjects=string_to_array(payload->>'subjects',','),experience=payload->>'experience',intro=payload->>'intro',teaching_style=payload->>'style',weekly_slots=payload->'slots' where mentor_id=u.user_id;
  if not found then raise exception 'invalid_state';end if;
 end if;
 if (payload-keys)<>'{}'::jsonb then raise exception 'invalid_input';end if;
 update public.profiles set member_data=payload where user_id=u.user_id;return true;
end$$;
create function public.mentor_directory() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('mentor_id',m.mentor_id,'profile',p.member_data,'rating',(select avg(rating) from public.reviews where mentor_id=m.mentor_id and reviewed_comment is not null))),'[]')
 from public.mentor_profiles m join public.profiles p on p.user_id=m.mentor_id join public.profiles viewer on viewer.user_id=auth.uid() and viewer.environment=p.environment
 where p.role='mentor' and p.member_data is not null and m.verification_status='verified' and eeon_internal.eligible(p.user_id,'profile')
$$;
create function eeon_internal.profile_allowed(uid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select eeon_internal.eligible(uid,'profile')
$$;
revoke all on function eeon_internal.profile_allowed(uuid) from public,anon;
grant execute on function eeon_internal.profile_allowed(uuid) to authenticated;
create policy valid_profile on public.student_records as restrictive to authenticated using(eeon_internal.profile_allowed(auth.uid())) with check(eeon_internal.profile_allowed(auth.uid()));
create policy mentor_permission on public.mentor_profiles as restrictive for select to authenticated using(eeon_internal.profile_allowed(mentor_id) or eeon_internal.has_role('admin'));
revoke all on function public.register_member(text),public.member_consent(text,text),public.my_account(),public.save_member(jsonb),public.mentor_directory() from public,anon,authenticated;
grant execute on function public.register_member(text),public.member_consent(text,text),public.my_account(),public.save_member(jsonb),public.mentor_directory() to authenticated;