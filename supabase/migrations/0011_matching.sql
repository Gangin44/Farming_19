-- 06. Existing appointments with explicit availability keep their original agreement.
alter table public.matches add column request text;
create function eeon_internal.slot_ok(mid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.matches m join public.mentor_profiles t on t.mentor_id=m.mentor_id
 cross join lateral jsonb_array_elements(t.weekly_slots) w
 where m.match_id=mid and t.verification_status='verified' and eeon_internal.valid_pair(m.student_id,m.mentor_id)
 and eeon_internal.eligible(m.student_id,'lesson') and eeon_internal.eligible(m.mentor_id,'lesson')
 and exists(select from unnest(t.subjects) s where trim(s)=m.subject)
 and t.teaching_style in ('온라인·대면',case m.lesson_type when 'online' then '온라인' when 'offline' then '대면' end)
 and (m.starts_at at time zone 'Asia/Seoul')::date=(m.ends_at at time zone 'Asia/Seoul')::date
 and (array['월','화','수','목','금','토','일'])[extract(isodow from m.starts_at at time zone 'Asia/Seoul')::int]=w->>'day'
 and (m.starts_at at time zone 'Asia/Seoul')::time>=(w->>'start')::time
 and (m.ends_at at time zone 'Asia/Seoul')::time<=(w->>'end')::time)
$$;
create function eeon_internal.recheck_slot() returns trigger language plpgsql security definer set search_path='' as $$begin
 if new.request is not null and new.status in ('accepted','approved') and not eeon_internal.slot_ok(new.match_id)
 then raise exception 'invalid_state';end if;return new;
end$$;
create trigger check_new_slot before update of status on public.matches for each row execute function eeon_internal.recheck_slot();
revoke all on function eeon_internal.slot_ok(uuid),eeon_internal.recheck_slot(),public.request_match(uuid,text,text,timestamptz,timestamptz),public.verify_mentor(uuid,text),public.add_review(uuid,int,text) from public,anon,authenticated;

create function public.meeting_action(cmd jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();k uuid:=(cmd->>'id')::uuid;admin boolean:=eeon_internal.has_role('admin'); op text:=cmd->>'op';
 tid uuid:=(cmd->>'mentor_id')::uuid;mid uuid;res jsonb;
begin
 if uid is null then raise exception 'unauthenticated';end if;
 if op='list' then
  select jsonb_agg(to_jsonb(m)||jsonb_build_object('lesson_id',l.lesson_id,'title',l.settings->>'title',
    'completed_at',(select created_at from public.match_history h where h.match_id=m.match_id and h.status='completed' limit 1),
    'reviewed',exists(select from public.reviews r where r.lesson_id=l.lesson_id)) order by m.created_at desc)
  into res from public.matches m left join public.lessons l using(match_id) where uid in(m.student_id,m.mentor_id) or admin;
 elsif op='directory' or (op='pending' and admin) then
  select jsonb_agg(jsonb_build_object('mentor_id',t.mentor_id,'profile',p.member_data,'rating',x.rating,'count',x.n))
  into res from public.mentor_profiles t join public.profiles p on p.user_id=t.mentor_id
   join public.profiles viewer on viewer.user_id=uid and viewer.environment=p.environment
   cross join lateral (select avg(rating) rating,count(*) n from public.reviews where mentor_id=t.mentor_id and reviewed_comment is not null) x
   where t.verification_status=case when op='pending' then 'pending' else 'verified' end and p.member_data is not null
   and eeon_internal.eligible(p.user_id,'profile') and not exists(select from public.blocks where blocker_id in(uid,t.mentor_id) and blocked_id in(uid,t.mentor_id));
 elsif op='request' and eeon_internal.has_role('student') then
  mid:=public.request_match(tid,cmd->>'subject',cmd->>'lesson_type',(cmd->>'starts_at')::timestamptz,(cmd->>'ends_at')::timestamptz);
  update public.matches set request=coalesce(cmd->>'request',subject) where match_id=mid;
  if not eeon_internal.slot_ok(mid) then raise exception 'invalid_state';end if;
  insert into public.availability(mentor_id,starts_at,ends_at) select mentor_id,starts_at,ends_at from public.matches where match_id=mid on conflict do nothing;
  insert into public.notifications(user_id,kind,source_id) values(tid,'requested',mid);
  return jsonb_build_object('match_id',mid,'lesson_id',null,'status','requested');
 elsif op='verify' and admin then
  if not exists(select from public.profiles where user_id=k and member_data is not null and eeon_internal.eligible(k,'profile')) then raise exception 'invalid_state';end if;
  perform public.verify_mentor(k,cmd->>'decision');return jsonb_build_object('verification_status',cmd->>'decision');
 elsif op='open' then
  perform 1 from public.matches m join public.lessons l using(match_id) where l.lesson_id=k for update of m;
  if not eeon_internal.can_lesson(k,'approved','mentor') or length(trim(cmd->>'title')) not between 1 and 120 then raise exception 'not_found';end if;
  update public.lessons set settings=settings||jsonb_build_object('title',cmd->>'title') where lesson_id=k returning match_id into mid;
  return jsonb_build_object('match_id',mid,'lesson_id',k,'title',cmd->>'title');
 elsif op='review' then
  perform public.add_review(k,(cmd->>'rating')::int,cmd->>'comment');
  return (select jsonb_build_object('review_id',review_id) from public.reviews where lesson_id=k);
 elsif op='reviews' then
  select jsonb_agg(jsonb_build_object('rating',r.rating,'comment',r.reviewed_comment)) into res from public.reviews r join public.mentor_profiles t using(mentor_id)
   where t.mentor_id=k and t.verification_status='verified' and r.reviewed_comment is not null;
 elsif op='moderation' and admin then
  select jsonb_agg(jsonb_build_object('review_id',review_id,'rating',rating,'comment',comment)) into res from public.reviews where reviewed_comment is null;
 elsif op='moderate' and admin then
  if (cmd->>'comment') ~ '[0-9@]|https?:|연락처|수급|가정환경|학생부' or length(cmd->>'comment') not between 2 and 150 then raise exception 'invalid_input';end if;
  update public.reviews set reviewed_comment=cmd->>'comment' where review_id=k;
  if not found then raise exception 'not_found';end if;
  return '{"reviewed":true}'::jsonb;
 else raise exception 'forbidden';end if;
 return coalesce(res,'[]');
end$$;
revoke all on function public.meeting_action(jsonb) from public,anon;
grant execute on function public.meeting_action(jsonb) to authenticated;
