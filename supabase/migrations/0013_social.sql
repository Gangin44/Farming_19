alter table public.posts add column board text not null default '정보 공유' check(board in ('질문·답변','정보 공유','멘토링')),add column title text not null default '게시글', add column deleted boolean not null default false;
alter table public.mentor_activities add column kind text not null default '과외' check(kind in ('과외','상담','교육봉사'));
create index comments_active on public.comments(post_id,created_at) where not hidden;
create index board_recent on public.posts(board,created_at desc) where not hidden and not deleted;
revoke all on public.posts,public.comments,public.post_reactions from public,anon,authenticated;
revoke insert(user_id,body),update(body) on public.posts from authenticated;
revoke insert(post_id,user_id,body),update(body) on public.comments from authenticated;
revoke insert(post_id,user_id) on public.post_reactions from authenticated;
revoke insert(lesson_id,mentor_id) on public.mentor_activities from authenticated;
revoke insert(user_id,body) on public.tickets from authenticated;
revoke execute on function public.certify_activity(uuid) from authenticated;
create function eeon_internal.notify_person(recipient uuid,topic text,obj uuid) returns void language sql security definer set search_path='' as $$
 insert into public.notifications(user_id,kind,source_id) values(recipient,topic,obj)
 on conflict(user_id,kind,source_id) do update set read_at=null,created_at=clock_timestamp()
$$;
revoke all on function eeon_internal.notify_person(uuid,text,uuid) from public,anon,authenticated;
create function public.social_action(cmd jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();admin boolean:=eeon_internal.has_role('admin');mentor boolean:=eeon_internal.has_role('mentor');
 op text:=cmd->>'op';k uuid:=(cmd->>'id')::uuid;pid uuid:=(cmd->>'post_id')::uuid;cid uuid:=(cmd->>'comment_id')::uuid;owner_id uuid;val text:=cmd->>'body';
 lid uuid:=(cmd->>'lesson_id')::uuid;fid uuid;staff uuid;res jsonb;flag public.flags;act public.mentor_activities;inc public.mentor_incentives;
 amount_new numeric:=(cmd->>'amount')::numeric;operation text:=cmd->>'action';
begin
 if uid is null or not exists(select from public.profiles where user_id=uid) then raise exception 'unauthenticated';end if;
 if op in ('create','edit','comment') and (length(trim(val)) not between 1 and 2000 or
 regexp_replace(lower(concat(cmd->>'title',val)),'[[:space:]()._+-]','','g') ~ '(01[016789][0-9]{7,8}|@|카톡|카카오톡|오픈채팅|인스타|텔레그램|https?:|kakao|instagram|연락처|전화번호|공일공)') then raise exception 'invalid_input';end if;
 if op='posts' then
  select jsonb_agg(jsonb_build_object('post_id',p.post_id,'alias','참여자 '||left(md5(p.user_id::text),6),'title',p.title,'board',p.board,'body',p.body,
    'created_at',p.created_at,'mine',p.user_id=uid,'reactions',(select count(*) from public.post_reactions r where r.post_id=p.post_id),
    'reacted',exists(select from public.post_reactions r where r.post_id=p.post_id and r.user_id=uid),
    'comments',coalesce((select jsonb_agg(jsonb_build_object('comment_id',c.comment_id,'alias','참여자 '||left(md5(c.user_id::text),6),'mine',c.user_id=uid,'body',c.body)
       order by c.created_at) from public.comments c where c.post_id=p.post_id and not c.hidden),'[]')) order by p.created_at desc)
   into res from public.posts p where not p.hidden and not p.deleted and (k is null or p.post_id=k) and (cmd->>'board' is null or p.board=cmd->>'board');
 elsif op='create' then
  insert into public.posts(user_id,title,board,body) values(uid,cmd->>'title',cmd->>'board',val) returning post_id into fid;
  return jsonb_build_object('post_id',fid);
 elsif op in ('edit','remove','comment','react','undo') then
  select user_id into owner_id from public.posts where post_id=k and not hidden and not deleted for update;
  if owner_id is null then raise exception 'not_found';end if;
  if op='react' then
   insert into public.post_reactions(user_id,post_id) values(uid,k) on conflict do nothing;
   if found and owner_id<>uid then perform eeon_internal.notify_person(owner_id,'reaction',k);end if;
  elsif op='undo' then delete from public.post_reactions where post_id=k and user_id=uid;
  elsif op='comment' then
   insert into public.comments(user_id,post_id,body) values(uid,k,val) returning comment_id into fid;
   if owner_id<>uid then perform eeon_internal.notify_person(owner_id,'comment',k);end if;
   return jsonb_build_object('comment_id',fid);
  elsif owner_id<>uid then raise exception 'not_found';
  elsif op='edit' then update public.posts set board=cmd->>'board',title=cmd->>'title',body=val where post_id=k;
  else update public.posts set deleted=true,hidden=true,title='',body='' where post_id=k;
   delete from public.post_reactions where post_id=k;
  end if;
  return jsonb_build_object('post_id',k);
 elsif op='flag' then
  if num_nonnulls(pid,cid)<>1 or not exists(select from public.posts p where not p.hidden and not p.deleted and
   (p.post_id=pid or exists(select from public.comments c where c.post_id=p.post_id and not c.hidden and c.comment_id=cid))) then raise exception 'not_found';end if;
  return jsonb_build_object('flag_id',eeon_internal.new_flag(cmd->>'reason','safety',null,pid,cid),'status','open');
 elsif op='moderate' and admin then
  select * into flag from public.flags where flag_id=k and assigned_to=uid for update;
  if not found or operation is null or operation not in ('hide','restore','resolve') or (flag.lesson_id is not null and operation<>'resolve') then raise exception 'not_found';end if;
  if operation<>'resolve' then
   update public.posts set hidden=(operation='hide') where post_id=flag.post_id and not deleted;
   update public.comments set hidden=(operation='hide') where comment_id=flag.comment_id;
  end if;
  update public.flags set status=operation where flag_id=k;
  insert into public.audit_logs(actor_id,action,target_id,result,reason_code) values(uid,'moderate',k,'ok',operation);
  return jsonb_build_object('status',operation);
 elsif op='settings' then
  return coalesce((select preferences from public.settings where user_id=uid),'{"lessons":true,"support":true,"community":true}'::jsonb);
 elsif op='save' then
  res:=jsonb_build_object('lessons',(cmd->>'lessons')::boolean,'support',(cmd->>'support')::boolean,'community',(cmd->>'community')::boolean);
  insert into public.settings(user_id,preferences) values(uid,res) on conflict(user_id) do update set preferences=excluded.preferences;
 elsif op='payments' then select jsonb_agg(to_jsonb(p)-'user_id' order by created_at desc) into res from public.payment_history p where user_id=uid;
 elsif op='payment' then select to_jsonb(p)-'user_id' into res from public.payment_history p where user_id=uid and payment_id=k;
  if not found then raise exception 'not_found';end if;
 elsif op='ticket' then select to_jsonb(t)-'assigned_to'-'user_id' into res from public.tickets t where user_id=uid and ticket_id=k;
  if not found then raise exception 'not_found';end if;
 elsif op='tickets' or (op='assigned' and admin) then
  select jsonb_agg(to_jsonb(t)-'assigned_to'-'user_id' order by created_at desc) into res from public.tickets t
   where (op='tickets' and user_id=uid) or (op='assigned' and assigned_to=uid);
 elsif op='ask' then
  select p.user_id into staff from public.profiles p join public.profiles r on r.user_id=uid and p.environment=r.environment where p.role='admin' order by p.user_id limit 1;
  insert into public.tickets(user_id,assigned_to,body) values(uid,staff,val) returning ticket_id into fid;
  return jsonb_build_object('ticket_id',fid,'status','open');
 elsif op='answer' and admin then
  update public.tickets set answer=cmd->>'answer' where assigned_to=uid and ticket_id=k and answer is null returning user_id into owner_id;
  if not found then raise exception 'invalid_state';end if;
  perform eeon_internal.notify_person(owner_id,'ticket',k);
  insert into public.audit_logs(actor_id,action,target_id,result,reason_code) values(uid,'answer',k,'ok','support');
  return jsonb_build_object('ticket_id',k,'status','answered');
 elsif op in ('compose','resumes','resume') and eeon_internal.has_role('student') and eeon_internal.eligible(uid,'profile') then
  if op='compose' then
   if jsonb_typeof(cmd->'items') is distinct from 'array' or jsonb_array_length(cmd->'items') not between 1 and 60 then raise exception 'invalid_input';end if;
   insert into public.resumes(user_id,body) values(uid,jsonb_build_object('title',cmd->>'title','items',cmd->'items')) returning resume_id into fid;
   return jsonb_build_object('resume_id',fid);
  elsif op='resumes' then select jsonb_agg(jsonb_build_object('resume_id',resume_id,'title',body->>'title','created_at',created_at) order by created_at desc) into res from public.resumes where user_id=uid;
  else select body||jsonb_build_object('resume_id',resume_id,'created_at',created_at) into res from public.resumes where user_id=uid and resume_id=k;
   if not found then raise exception 'not_found';end if;
  end if;
 elsif op='submit' and mentor then
  if not exists(select from public.matches m join public.lessons l using(match_id) join public.mentor_profiles t using(mentor_id)
    where l.lesson_id=lid and m.mentor_id=uid and t.verification_status='verified' and m.status='completed' and eeon_internal.eligible(uid,'lesson')) then raise exception 'invalid_state';end if;
  insert into public.mentor_activities(lesson_id,mentor_id,kind) values(lid,uid,cmd->>'kind') returning activity_id into fid;
  return jsonb_build_object('activity_id',fid);
 elsif (op='queue' and admin) or (op in ('activities','incentives','certificate') and mentor) then
  select jsonb_agg(jsonb_build_object('activity_id',a.activity_id,'lesson_id',a.lesson_id,'kind',a.kind,'starts_at',m.starts_at,
    'minutes',floor(extract(epoch from m.ends_at-m.starts_at)/60),'subject',m.subject,'lesson_type',m.lesson_type,'certified_at',a.certified_at,'amount',i.amount,
    'history',coalesce((select jsonb_agg(jsonb_build_object('amount',h.amount,'previous_amount',h.previous_amount,'created_at',h.created_at) order by h.created_at)
    from public.incentive_history h where h.incentive_id=i.incentive_id),'[]')) order by a.created_at desc)
  into res from public.mentor_activities a join public.lessons l using(lesson_id) join public.matches m using(match_id)
   left join public.mentor_incentives i using(activity_id)
  where m.status='completed' and m.mentor_id=a.mentor_id and (op='queue' or a.mentor_id=uid)
   and (op<>'incentives' or (a.certified_at is not null and i.amount is not null)) and (op<>'certificate' or (a.activity_id=k and a.certified_at is not null));
  if op='certificate' then if res is null then raise exception 'not_found';end if;return res->0;end if;
 elsif op in ('certify','pay') and admin then
  select * into act from public.mentor_activities where activity_id=k for update;
  if not found then raise exception 'not_found';end if;
  if op='certify' then
   if act.certified_at is null then perform public.certify_activity(k);perform eeon_internal.notify_person(act.mentor_id,'certificate',k);end if;
   return (select jsonb_build_object('activity_id',k,'certified_at',certified_at) from public.mentor_activities where activity_id=k);
  end if;
  if act.certified_at is null then raise exception 'invalid_state';end if;
  select * into inc from public.mentor_incentives where activity_id=k;
  if inc.amount is distinct from amount_new then
   insert into public.mentor_incentives(activity_id,amount,updated_by) values(k,amount_new,uid)
    on conflict(activity_id) do update set amount=excluded.amount,updated_by=uid returning incentive_id into fid;
   insert into public.incentive_history(incentive_id,actor_id,previous_amount,amount) values(fid,uid,inc.amount,amount_new);
   perform eeon_internal.notify_person(act.mentor_id,'incentive',k);
   insert into public.audit_logs(actor_id,action,target_id,result,reason_code) values(uid,'incentive',k,'ok','activity');
  end if;
  return jsonb_build_object('activity_id',k,'amount',amount_new);
 else raise exception 'not_found';end if;
 return coalesce(res,'[]'::jsonb);
end$$;
revoke all on function public.social_action(jsonb) from public,anon;
grant execute on function public.social_action(jsonb) to authenticated;
