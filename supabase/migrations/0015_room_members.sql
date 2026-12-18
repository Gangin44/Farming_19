-- One active entry per account. A peer's first departure must not end the room.
create table eeon_internal.room_members(
  lesson_id uuid references public.lessons on delete cascade,
  user_id uuid references public.profiles on delete cascade,
  primary key(lesson_id,user_id)
);
alter table eeon_internal.room_members enable row level security;
revoke all on eeon_internal.room_members from public,anon,authenticated;

create or replace function public.lesson_action(cmd jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare lid uuid:=(cmd->>'lid')::uuid; res jsonb;
begin
 if cmd->>'op'='presence' then
  if not eeon_internal.can_lesson(lid,'approved') then raise exception 'not_found';end if;
  perform 1 from public.lessons where lesson_id=lid for update;
  if not found or not eeon_internal.can_lesson(lid,'approved') then raise exception 'not_found';end if;
  if cmd->>'state'='enter' then
    insert into eeon_internal.room_members values(lid,auth.uid()) on conflict do nothing;
    update public.lessons set first_entry=coalesce(first_entry,now()),last_exit=null where lesson_id=lid;
  elsif cmd->>'state'='leave' then
    delete from eeon_internal.room_members where lesson_id=lid and user_id=auth.uid();
    if found and not exists(select 1 from eeon_internal.room_members where lesson_id=lid) then
      update public.lessons set last_exit=clock_timestamp() where lesson_id=lid;
    end if;
  else raise exception 'invalid_input';end if;
  return jsonb_build_object('state',cmd->>'state');
 elsif cmd->>'op'='flags' and eeon_internal.has_role('admin') then
  select jsonb_agg((to_jsonb(f)-'assigned_to'-'reporter_id')||jsonb_build_object('reported',coalesce(p.body,c.body)) order by f.created_at desc) into res
    from public.flags f left join public.posts p using(post_id) left join public.comments c on c.comment_id=f.comment_id
    where f.assigned_to=auth.uid();
  return coalesce(res,'[]'::jsonb);
 end if;
 return public.base_lesson_action(cmd);
end$$;
revoke all on function public.lesson_action(jsonb) from public,anon;
grant execute on function public.lesson_action(jsonb) to authenticated;
-- Keep the student home, session RPC, and directory consistent after a block or suspension.
create function eeon_internal.mentor_visible(t uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(
   select from public.profiles p join public.profiles viewer on p.environment=viewer.environment
   join public.mentor_profiles mp on mp.mentor_id=p.user_id
   where p.user_id=t and viewer.user_id=auth.uid() and p.role='mentor' and p.member_data is not null
     and not p.participation_limited and mp.verification_status='verified' and eeon_internal.eligible(t,'profile')
     and not exists(select from public.blocks b where (b.blocker_id=auth.uid() and b.blocked_id=t) or (b.blocker_id=t and b.blocked_id=auth.uid())))
$$;
revoke all on function eeon_internal.mentor_visible(uuid) from public,anon;
grant execute on function eeon_internal.mentor_visible(uuid) to authenticated;
create policy listed_mentor on public.mentor_profiles as restrictive for select to authenticated
 using(mentor_id=auth.uid() or eeon_internal.has_role('admin') or eeon_internal.mentor_visible(mentor_id));
create or replace function public.mentor_directory() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('mentor_id',p.user_id,'profile',p.member_data,'rating',s.rating,'count',s.n)
   order by p.user_id),'[]'::jsonb)
 from public.profiles p cross join lateral (
  select avg(r.rating) rating,count(*) n from public.reviews r where r.mentor_id=p.user_id and r.reviewed_comment is not null
 ) s where p.role='mentor' and eeon_internal.mentor_visible(p.user_id)
$$;
alter function public.meeting_action(jsonb) rename to base_meeting_action;
revoke all on function public.base_meeting_action(jsonb) from public,anon,authenticated;
create function public.meeting_action(cmd jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'unauthenticated';end if;
 if cmd->>'op'='directory' then return public.mentor_directory();end if;
 if cmd->>'op'='reviews' and not eeon_internal.mentor_visible((cmd->>'id')::uuid) then return '[]'::jsonb;end if;
 return public.base_meeting_action(cmd);
end$$;
revoke all on function public.meeting_action(jsonb),public.mentor_directory() from public,anon;
grant execute on function public.meeting_action(jsonb),public.mentor_directory() to authenticated;
