-- Keep the room gate in PostgreSQL even when the web client is bypassed.
alter table public.messages add column request_id uuid, add unique(user_id,request_id);
alter table public.feedback_revisions add column understanding text;
create unique index one_submission_per_assignment on public.submissions(assignment_id);
create table public.exam_days(exam_id uuid primary key default gen_random_uuid(),student_id uuid not null references public.profiles,day date not null,title text not null);
create table public.journal(lesson_id uuid references public.lessons,study_log_id uuid references public.study_logs on delete cascade,primary key(lesson_id,study_log_id));
alter table public.exam_days enable row level security;
alter table public.journal enable row level security;
revoke all on public.exam_days,public.journal from public,anon,authenticated;
revoke insert(lesson_id,user_id,body) on public.messages from authenticated;
revoke insert(lesson_id,mentor_id,body) on public.session_notes from authenticated;
revoke insert(lesson_id,mentor_id,title,due_at) on public.assignments from authenticated;
revoke insert(lesson_id,assignment_id,student_id,body) on public.submissions from authenticated;
revoke insert(file_id,lesson_id,user_id,path,assignment_id,mime,bytes) on public.files from authenticated;
revoke insert(lesson_id,blocker_id,blocked_id) on public.blocks from authenticated;
revoke insert(reporter_id,post_id,comment_id,lesson_id,reason) on public.flags from authenticated;
revoke execute on function public.grade_submission(uuid,int,int,text) from authenticated;
create policy own_notes on public.session_notes as restrictive for select to authenticated using(mentor_id=auth.uid());
do $$declare t text;begin
 if exists(select from pg_publication where pubname='supabase_realtime') then
  foreach t in array array['messages','notifications'] loop
   if not exists(select from pg_publication_tables where pubname='supabase_realtime' and tablename=t and schemaname='public') then
    execute format('alter publication supabase_realtime add table public.%I',t);
   end if;
  end loop;
 end if;
end$$;
create function eeon_internal.new_flag(reason_text text,why text,lid uuid,pid uuid,cid uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare fid uuid;staff uuid;begin
 if why is null or why not in ('safety','help') or length(trim(reason_text)) not between 1 and 150 then raise exception 'invalid_input';end if;
 select p.user_id into staff from public.profiles p join public.profiles r on r.user_id=auth.uid() and p.environment=r.environment where p.role='admin' order by p.user_id limit 1;
 insert into public.flags(reporter_id,lesson_id,post_id,comment_id,reason,purpose,assigned_to,expires_at,scope_from,scope_until)
 values(auth.uid(),lid,pid,cid,reason_text,why,staff,now()+interval '1 day',now()-interval '30 minutes',clock_timestamp()) returning flag_id into fid;
 if staff is not null then insert into public.notifications(user_id,kind,source_id) values(staff,'flag',fid);end if;
 return fid;
end$$;
revoke all on function eeon_internal.new_flag(text,text,uuid,uuid,uuid) from public,anon,authenticated;
create function public.lesson_action(cmd jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();lid uuid:=(cmd->>'lid')::uuid;k uuid:=(cmd->>'id')::uuid;op text:=cmd->>'op';
 m public.matches;mentor boolean;active boolean;other uuid;fid uuid:=gen_random_uuid();aid uuid:=(cmd->>'assignment_id')::uuid;
 sid uuid;requested uuid:=(cmd->>'request_id')::uuid;note text:=cmd->>'body';help boolean;res jsonb;rev int;
begin
 if uid is null then raise exception 'unauthenticated';end if;
 if op='alerts' then
  select jsonb_agg(jsonb_build_object('kind',kind,'source_id',source_id,'created_at',created_at) order by created_at desc) into res from public.notifications where user_id=uid;
 elsif op='flags' and eeon_internal.has_role('admin') then
  select jsonb_agg(to_jsonb(f)-'reporter_id'-'assigned_to' order by created_at desc) into res from public.flags f where assigned_to=uid;
 elsif op='review' and eeon_internal.has_role('admin') then
  select jsonb_agg(r) into res from public.review_flag(k,cmd->>'reason_code') r;
 elsif op='scores' and eeon_internal.has_role('student') and eeon_internal.eligible(uid,'profile') then
  select jsonb_agg(jsonb_build_object('feedback_id',f.feedback_id,'lesson_id',f.lesson_id,'subject',x.subject,'score',f.score,
    'revision',f.revision,'understanding',r.understanding,'body',f.body,'day',(f.created_at at time zone 'Asia/Seoul')::date) order by f.created_at,f.feedback_id)
   into res from public.feedback f join public.feedback_revisions r using(feedback_id,lesson_id,revision)
   join public.lessons l using(lesson_id) join public.matches x using(match_id)
   where x.student_id=uid and x.status in ('approved','completed');
 elsif op='exam' and eeon_internal.has_role('student') and eeon_internal.eligible(uid,'profile') then
  insert into public.exam_days(student_id,day,title) values(uid,(cmd->>'day')::date,cmd->>'title') returning exam_id into fid;
  return jsonb_build_object('exam_id',fid);
 elsif op='exams' and eeon_internal.has_role('student') then
  select jsonb_agg(e order by day) into res from public.exam_days e where student_id=uid;
 elsif op='work' then
  select jsonb_agg(jsonb_build_object('assignment_id',a.assignment_id,'lesson_id',a.lesson_id,'title',a.title,'subject',x.subject,'due_at',a.due_at,
   'submission_id',s.submission_id,'answer',s.body,'grade',case when f.feedback_id is not null then
    jsonb_build_object('feedback_id',f.feedback_id,'revision',f.revision,'score',f.score,'body',f.body,'understanding',r.understanding) end) order by a.created_at)
   into res from public.assignments a join public.lessons l using(lesson_id) join public.matches x using(match_id)
   left join public.submissions s using(assignment_id,lesson_id) left join public.feedback f using(submission_id,lesson_id)
   left join public.feedback_revisions r on r.feedback_id=f.feedback_id and r.revision=f.revision
   where (lid is null or a.lesson_id=lid) and eeon_internal.can_lesson(a.lesson_id);
 else
  select x.* into m from public.lessons l join public.matches x using(match_id) where l.lesson_id=lid for share of x;
  if not found or not eeon_internal.can_lesson(lid) then raise exception 'not_found';end if;
  mentor:=uid=m.mentor_id;active:=m.status='approved';other:=case when mentor then m.student_id else m.mentor_id end;
  if op='token' and active and m.lesson_type='online' and exists(select from public.profiles where user_id=uid and environment=cmd->>'policy') then
   return '{"ready":true}'::jsonb;
  elsif op='block' then
   insert into public.blocks(lesson_id,blocker_id,blocked_id) values(lid,uid,other);return '{"blocked":true}'::jsonb;
  elsif op='flag' then
   return jsonb_build_object('flag_id',eeon_internal.new_flag(cmd->>'reason',cmd->>'purpose',lid,null,null),'status','open');
  elsif op='messages' then
   select jsonb_agg(jsonb_build_object('message_id',message_id,'body',body,'mine',user_id=uid,'created_at',created_at) order by created_at,message_id) into res
   from public.messages where lesson_id=lid;
  elsif op='read' then
   return jsonb_build_object('lesson_id',lid,'status',m.status,'lesson_type',m.lesson_type,'subject',m.subject,
   'messages',public.lesson_action(jsonb_build_object('op','messages','lid',lid)),
   'assignments',public.lesson_action(jsonb_build_object('op','work','lid',lid)),
   'notes',coalesce((select jsonb_agg(jsonb_build_object('body',body,'created_at',created_at) order by created_at) from public.session_notes where lesson_id=lid and mentor_id=uid),'[]'),
   'files',coalesce((select jsonb_agg(jsonb_build_object('file_id',file_id,'assignment_id',assignment_id,'bytes',bytes,'mime',mime)) from public.files f
     where lesson_id=lid and exists(select from storage.objects o where o.bucket_id='eeon-lessons' and o.name=f.path)),'[]'),
   'journal',coalesce((select jsonb_agg(jsonb_build_object('body',s.result->>'reflection','minutes',s.minutes,'day',s.result->>'day'))
    from public.journal j join public.study_logs s using(study_log_id) where j.lesson_id=lid and s.student_id=m.student_id and s.result->>'subject'=m.subject),'[]'));
  elsif op='send' and active and requested is not null then
   if note is null or length(trim(note)) not between 1 and 2000 or regexp_replace(lower(note),'[[:space:]()._+-]','','g') ~ '(01[016789][0-9]{7,8}|@|카톡|카카오톡|오픈채팅|인스타|텔레그램|https?:|kakao|instagram|연락처|전화번호|공일공)' then raise exception 'invalid_input';end if;
   help:=regexp_replace(note,'[[:space:]]','','g') ~ '(도와줘|도움이필요|죽고싶|자해|자살|위험해|폭력|학대|괴롭힘|사라지고싶)';
   insert into public.messages(lesson_id,user_id,body,request_id) values(lid,uid,note,requested) on conflict do nothing returning message_id into fid;
   if not found then
    select message_id into fid from public.messages where user_id=uid and request_id=requested and body=note and lesson_id=lid;
    if not found then raise exception 'duplicate';end if;
   else
    insert into public.notifications(user_id,kind,source_id) values(other,'message',lid) on conflict(user_id,kind,source_id) do update set read_at=null,created_at=now();
    if help then perform eeon_internal.new_flag('상담 중 도움 확인 요청','help',lid,null,null);end if;
   end if;
   return jsonb_build_object('message_id',fid,'help',help);
  elsif op='note' and mentor then
   insert into public.session_notes(lesson_id,mentor_id,body) values(lid,uid,note) returning note_id into fid;
   return jsonb_build_object('note_id',fid);
  elsif op='share' and active and not mentor and exists(select from public.study_logs where student_id=uid and study_log_id=k and result->>'subject'=m.subject) then
   insert into public.journal values(lid,k) on conflict do nothing;return '{"shared":true}'::jsonb;
  elsif op='file' and (active or aid is not null) then
   insert into public.files(file_id,lesson_id,user_id,assignment_id,path,mime,bytes) values(fid,lid,uid,aid,lid::text||'/'||uid::text||'/'||fid::text,cmd->>'mime',(cmd->>'bytes')::int);
   return jsonb_build_object('file_id',fid);
  elsif op in ('download','link','upload') then
   select jsonb_build_object('file_id',file_id,'path',path,'mime',mime) into res from public.files f where f.lesson_id=lid and f.file_id=k
    and ((op='upload' and f.user_id=uid and f.mime=cmd->>'mime' and f.bytes=(cmd->>'bytes')::int and (active or f.assignment_id is not null))
       or (op<>'upload' and exists(select from storage.objects o where o.bucket_id='eeon-lessons' and o.name=f.path)));
   if not found then raise exception 'not_found';end if;
  elsif op='assign' and mentor then
   insert into public.assignments(lesson_id,mentor_id,title,due_at) values(lid,uid,cmd->>'title',(cmd->>'due_at')::timestamptz) returning assignment_id into fid;
   insert into public.notifications(user_id,kind,source_id) values(other,'assignment',lid) on conflict(user_id,kind,source_id) do update set read_at=null,created_at=now();
   return jsonb_build_object('assignment_id',fid);
  elsif op='submit' and not mentor and exists(select from public.assignments where lesson_id=lid and assignment_id=k) then
   insert into public.submissions(lesson_id,assignment_id,student_id,body) values(lid,k,uid,note) returning submission_id into fid;
   insert into public.notifications(user_id,kind,source_id) values(other,'submission',lid) on conflict(user_id,kind,source_id) do update set read_at=null,created_at=now();
   return jsonb_build_object('submission_id',fid);
  elsif op='revisions' and exists(select from public.feedback where feedback_id=k and lesson_id=lid) then
   select jsonb_agg(r order by revision) into res from public.feedback_revisions r where feedback_id=k and lesson_id=lid;
  elsif op='grade' and mentor then
   if k is null then
    select submission_id into sid from public.submissions where lesson_id=lid and submission_id=(cmd->>'submission_id')::uuid;
    rev:=0;
   else
    select submission_id into sid from public.feedback where feedback_id=k and lesson_id=lid and mentor_id=uid;
    rev:=(cmd->>'revision')::int;
   end if;
   if sid is null or rev is null or cmd->>'understanding' is null or cmd->>'understanding' not in ('기초','이해','응용') then raise exception 'not_found';end if;
   fid:=public.grade_submission(sid,rev,(cmd->>'score')::int,note);
   update public.feedback_revisions set understanding=cmd->>'understanding' where feedback_id=fid and revision=rev+1;
   insert into public.notifications(user_id,kind,source_id) values(other,'feedback',lid) on conflict(user_id,kind,source_id) do update set read_at=null,created_at=now();
   return jsonb_build_object('feedback_id',fid,'revision',rev+1);
  else raise exception 'not_found';end if;
 end if;
 return coalesce(res,'[]'::jsonb);
end$$;
revoke all on function public.lesson_action(jsonb) from public,anon;
grant execute on function public.lesson_action(jsonb) to authenticated;
