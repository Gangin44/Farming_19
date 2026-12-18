create function public.verify_mentor(uid uuid,decision text) returns void language plpgsql security definer set search_path='' as $$begin
 if not eeon_internal.has_role('admin') then raise exception 'forbidden';end if;
 perform 1 from public.mentor_profiles where mentor_id=uid for update;
 update public.mentor_profiles set verification_status=decision where mentor_id=uid and verification_status='pending'
 and decision in ('verified','rejected') and exists(select from public.profiles where user_id=uid and role='mentor');
 if not found then raise exception 'invalid_state';end if;
 insert into public.audit_logs(actor_id,action,target_id,result,reason_code) values(auth.uid(),'verify_mentor',uid,decision,'verification');
end$$;

create function public.certify_activity(aid uuid) returns void language plpgsql security definer set search_path='' as $$begin
 if not eeon_internal.has_role('admin') then raise exception 'forbidden';end if;
 perform 1 from public.mentor_activities a join public.lessons l using(lesson_id) join public.matches m using(match_id)
 where a.activity_id=aid and m.status='completed' and a.mentor_id=m.mentor_id for update of a;
 if not found then raise exception 'invalid_state';end if;
 update public.mentor_activities set certified_by=auth.uid(),certified_at=now() where activity_id=aid and certified_at is null;
 if found then insert into public.audit_logs(actor_id,action,target_id,result,reason_code) values(auth.uid(),'certify',aid,'ok','activity');end if;
end$$;
revoke all on function public.certify_activity(uuid) from public,anon,authenticated;
grant execute on function public.certify_activity(uuid) to authenticated;

create function public.request_match(t uuid,topic text,kind text,s timestamptz,e timestamptz) returns uuid language plpgsql security definer set search_path='' as $$declare mid uuid;begin
 perform 1 from public.mentor_profiles where mentor_id=t for share;
 if not eeon_internal.valid_pair(auth.uid(),t) then raise exception 'forbidden';end if;
 if s>=e or length(trim(topic))=0 then raise exception 'invalid_input';end if;
 insert into public.matches(student_id,mentor_id,subject,lesson_type,starts_at,ends_at) values(auth.uid(),t,topic,kind,s,e) returning match_id into mid;
 insert into public.match_history(match_id,actor_id,status) values(mid,auth.uid(),'requested');return mid;
end$$;

create function public.transition_match(mid uuid,act text) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.matches; op boolean:=eeon_internal.has_role('admin'); teacher boolean; dest text; lid uuid;
begin
 select * into m from public.matches where match_id=mid and (op or auth.uid() in(student_id,mentor_id)) for update;
 if not found then raise exception 'not_found';end if;
 teacher:=m.mentor_id=auth.uid() and eeon_internal.has_role('mentor');
 if (act='approve' and not op) or (act in ('accept','complete') and not teacher) or (act='reject' and not (op or teacher)) then raise exception 'forbidden';end if;
 dest:=case when act='accept' and m.status='requested' then 'accepted'
  when act='approve' and m.status='accepted' then 'approved'
  when act='complete' and m.status='approved' then 'completed'
  when act='reject' and ((teacher and m.status='requested') or (op and m.status='accepted')) then 'rejected'
  when act='cancel' and m.status in ('requested','accepted','approved') then 'cancelled' end;
 if dest is null then raise exception 'invalid_state';end if;
 if act in ('accept','approve') then
  perform 1 from public.mentor_profiles where mentor_id=m.mentor_id for share;
  perform 1 from public.availability a where a.mentor_id=m.mentor_id and a.starts_at<=m.starts_at and a.ends_at>=m.ends_at for share;
  if not found or not eeon_internal.valid_pair(m.student_id,m.mentor_id) then raise exception 'invalid_state';end if;
 end if;
 update public.matches set status=dest where match_id=mid;
 if dest='approved' then insert into public.lessons(match_id) values(mid);end if;
 select lesson_id into lid from public.lessons where match_id=mid;
 insert into public.match_history(match_id,actor_id,previous,status) values(mid,auth.uid(),m.status,dest);
 insert into public.notifications(user_id,kind,source_id) values(m.student_id,dest,mid),(m.mentor_id,dest,mid);
 return jsonb_build_object('match_id',mid,'status',dest,'lesson_id',lid);
end$$;

create function public.shared_goal(rid uuid,mid uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('goal',r.goal) from public.matches m join public.lessons l using(match_id) join public.student_records r on r.student_id=m.student_id
 where m.match_id=mid and r.record_id=rid and r.share_goal and eeon_internal.can_lesson(l.lesson_id,'approved','mentor') and eeon_internal.eligible(m.student_id,'share_goal')
$$;
create function public.match_detail(mid uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select to_jsonb(m)||jsonb_build_object('lesson_id',l.lesson_id,'history',coalesce((select jsonb_agg(h order by h.created_at) from public.match_history h where h.match_id=mid),'[]'),
 'work',coalesce((select jsonb_agg(jsonb_build_object('assignment_id',a.assignment_id,'title',a.title,'submission_id',s.submission_id,'feedback_id',f.feedback_id,'score',f.score,'activity_id',v.activity_id))
 from public.assignments a left join public.submissions s using(assignment_id,lesson_id) left join public.feedback f using(submission_id,lesson_id)
 left join public.mentor_activities v using(lesson_id) where a.lesson_id=l.lesson_id),'[]'))
 from public.matches m left join public.lessons l using(match_id) where m.match_id=mid
$$;

create function public.grade_submission(sid uuid,expected int,points int,note text) returns uuid language plpgsql security definer set search_path='' as $$
declare lid uuid;f public.feedback;prior int;begin
 select lesson_id into lid from public.submissions where submission_id=sid for update;
 if not eeon_internal.can_lesson(lid,null,'mentor') then raise exception 'not_found';end if;
 select * into f from public.feedback where submission_id=sid for update;
 if expected is distinct from coalesce(f.revision,0) then raise exception 'invalid_state';end if;
 prior:=f.score;
 if expected=0 then insert into public.feedback(lesson_id,submission_id,mentor_id,score,body) values(lid,sid,auth.uid(),points,note) returning * into f;
 else update public.feedback set score=points,body=note,revision=revision+1 where submission_id=sid returning * into f;end if;
 insert into public.feedback_revisions(feedback_id,lesson_id,revision,previous_score,score,evaluator_id,body) values(f.feedback_id,lid,f.revision,prior,points,auth.uid(),note);
 return f.feedback_id;
end$$;
create function public.add_review(lid uuid,stars int,note text) returns void language plpgsql security definer set search_path='' as $$begin
 perform 1 from public.lessons where lesson_id=lid for update;
 if not eeon_internal.can_lesson(lid,'completed','student') then raise exception 'not_found';end if;
 insert into public.reviews(lesson_id,student_id,mentor_id,rating,comment) select lid,m.student_id,m.mentor_id,stars,note from public.lessons join public.matches m using(match_id) where lesson_id=lid;
end$$;
create view public.public_reviews with(security_barrier=true) as select r.rating,r.reviewed_comment as comment from public.reviews r join public.mentor_profiles m using(mentor_id) where r.reviewed_comment is not null and m.verification_status='verified';
revoke all on public.public_reviews from public,anon,authenticated;
grant select on public.public_reviews to anon,authenticated;

create function public.review_flag(fid uuid,reason_code text) returns table(body text,created_at timestamptz) language plpgsql security definer set search_path='' as $$
declare f public.flags;begin
 select * into f from public.flags where flag_id=fid and assigned_to=auth.uid() and status='open' and expires_at>clock_timestamp() and purpose=$2 and lesson_id is not null
 and scope_from<scope_until and scope_until<=clock_timestamp() for update;
 if not found or not eeon_internal.has_role('admin') then raise exception 'forbidden';end if;
 insert into public.audit_logs(actor_id,action,target_id,result,reason_code) values(auth.uid(),'review_flag',fid,'allowed',$2);
 return query select m.body,m.created_at from public.messages m where m.lesson_id=f.lesson_id and m.created_at>=f.scope_from and m.created_at<f.scope_until order by m.created_at;
end$$;
do $$declare f regprocedure;begin
 foreach f in array array['public.verify_mentor(uuid,text)','public.request_match(uuid,text,text,timestamptz,timestamptz)','public.transition_match(uuid,text)',
 'public.shared_goal(uuid,uuid)','public.match_detail(uuid)','public.grade_submission(uuid,int,int,text)','public.add_review(uuid,int,text)','public.review_flag(uuid,text)']::regprocedure[] loop
  execute format('revoke all on function %s from public,anon,authenticated',f);
  execute format('grant execute on function %s to authenticated',f);
 end loop;
end$$;