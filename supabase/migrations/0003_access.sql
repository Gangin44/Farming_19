-- All privileged functions resolve only builtins and qualified application objects.
create function eeon_internal.has_role(wanted text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.profiles where user_id=auth.uid() and role=wanted)
$$;
create function eeon_internal.eligible(uid uuid,p text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.profiles u join public.consents c using(user_id) join public.identity_checks i using(user_id)
 where u.user_id=uid and u.age_checked_at<=now() and u.age_recheck_at>now() and c.purpose=p and c.revoked_at is null
 and (u.age_band='14plus' or (u.age_band='under14' and c.guardian_verified_at<=now()))
 and i.status='verified' and i.verified_at<=now() and i.expires_at>now() and i.provider_ref is not null and i.environment=u.environment
 and ((u.environment='production' and i.verification_method='provider_live') or
 (u.environment='test_only' and u.test_allowed and i.verification_method='provider_test' and current_setting('eeon.isolated_test',true)='on')))
$$;
create function eeon_internal.valid_pair(s uuid,t uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.profiles a join public.profiles b using(environment) join public.mentor_profiles m on m.mentor_id=b.user_id
 where a.user_id=s and b.user_id=t and a.role='student' and b.role='mentor' and m.verification_status='verified')
 and not exists(select from public.blocks where (blocker_id=s and blocked_id=t) or (blocker_id=t and blocked_id=s))
$$;
create function eeon_internal.can_lesson(lid uuid,phase text default null,party text default null) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.lessons l join public.matches m using(match_id) where l.lesson_id=lid and m.status in ('approved','completed')
 and (phase is null or phase=m.status) and ((auth.uid()=m.student_id and (party is null or party='student')) or (auth.uid()=m.mentor_id and (party is null or party='mentor')))
 and eeon_internal.valid_pair(m.student_id,m.mentor_id) and eeon_internal.eligible(m.student_id,'lesson') and eeon_internal.eligible(m.mentor_id,'lesson'))
$$;
revoke execute on all functions in schema eeon_internal from public,anon,authenticated;
grant usage on schema eeon_internal to authenticated;
grant execute on function eeon_internal.has_role(text),eeon_internal.can_lesson(uuid,text,text) to authenticated;

create policy self on profiles for select to authenticated using(user_id=auth.uid() or eeon_internal.has_role('admin'));
create policy self_edit on profiles for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
grant select,update(display_name) on profiles to authenticated;
create policy mentors on mentor_profiles for select to authenticated using(mentor_id=auth.uid() or verification_status='verified' or eeon_internal.has_role('admin'));
grant select(mentor_id,major,subjects,experience,verification_status) on mentor_profiles to authenticated;
create policy schedule on availability for select to authenticated using(exists(select from mentor_profiles m where m.mentor_id=availability.mentor_id and m.verification_status='verified') or mentor_id=auth.uid());
grant select on availability to authenticated;
create policy mentor_edit on mentor_profiles for update to authenticated using(mentor_id=auth.uid() and eeon_internal.has_role('mentor')) with check(mentor_id=auth.uid());
grant update(major,subjects,experience,evidence_ref) on mentor_profiles to authenticated;
create function eeon_internal.recheck() returns trigger language plpgsql set search_path='' as $$begin
 if row(new.major,new.subjects,new.experience,new.evidence_ref) is distinct from row(old.major,old.subjects,old.experience,old.evidence_ref) then new.verification_status:='pending';end if;
 return new;
end$$;
create trigger recheck before update on mentor_profiles for each row execute function eeon_internal.recheck();

do $$declare t text;begin
 foreach t in array array['consents','identity_checks','recommendations','bookmarks','resumes','payment_history','notifications','settings','tickets'] loop
  execute format('create policy owned on %I for select to authenticated using(user_id=auth.uid())',t);
  execute format('grant select on %I to authenticated',t);
 end loop;
 foreach t in array array['student_records','plans','tasks','study_logs','reports'] loop
  execute format('create policy learner on %I for all to authenticated using(student_id=auth.uid() and eeon_internal.has_role(''student'')) with check(student_id=auth.uid() and eeon_internal.has_role(''student''))',t);
  execute format('grant select on %I to authenticated',t);
 end loop;
 foreach t in array array['sources','resources','cases','admission_rules'] loop
  execute format('create policy reference on %I for select to authenticated using(true)',t);
  execute format('grant select on %I to authenticated',t);
 end loop;
 foreach t in array array['ai_budgets','ai_usage_logs','audit_logs','policy_reports','import_runs','incentive_history','opportunity_sources','opportunity_versions','documents','chunks'] loop
  execute format('create policy operators on %I for select to authenticated using(eeon_internal.has_role(''admin''))',t);
  execute format('grant select on %I to authenticated',t);
 end loop;
 foreach t in array array['lessons','messages','session_notes','assignments','submissions','feedback','feedback_revisions','files','reviews'] loop
  execute format('create policy participants on %I for select to authenticated using(eeon_internal.can_lesson(lesson_id))',t);
  execute format('grant select on %I to authenticated',t);
 end loop;
end$$;
revoke select on identity_checks from authenticated;
grant select(user_id,status,verification_method,verified_at,expires_at) on identity_checks to authenticated;
grant insert(student_id,goal,details,share_goal),update(goal,details,share_goal),delete on student_records to authenticated;
grant insert(student_id,goal,track,exam_date),update(goal,track,exam_date) on plans to authenticated;
grant insert(student_id,plan_id,title,due_at,source_resource_id,source_opportunity_id),update(title,due_at,completed_at) on tasks to authenticated;
grant insert(student_id,task_id,minutes,result),update(minutes,result) on study_logs to authenticated;
create policy published on opportunities for select to authenticated using(not review_required);
create policy own_items on recommendation_items for select to authenticated using(exists(select from recommendations r where r.recommendation_id=recommendation_items.recommendation_id));
create policy synthetic_only on ai_prompt_logs for select to authenticated using(eeon_internal.has_role('admin') and exists(select from ai_usage_logs u where u.request_id=ai_prompt_logs.request_id and u.synthetic));
grant select on opportunities,recommendation_items,ai_prompt_logs to authenticated;
create policy match_members on matches for select to authenticated using(auth.uid() in(student_id,mentor_id) or eeon_internal.has_role('admin'));
create policy match_events on match_history for select to authenticated using(exists(select from matches m where m.match_id=match_history.match_id));
grant select on matches,match_history to authenticated;
create policy chat on messages for insert to authenticated with check(user_id=auth.uid() and eeon_internal.can_lesson(lesson_id,'approved'));
create policy notes on session_notes for insert to authenticated with check(mentor_id=auth.uid() and eeon_internal.can_lesson(lesson_id,'approved','mentor'));
create policy give on assignments for insert to authenticated with check(mentor_id=auth.uid() and eeon_internal.can_lesson(lesson_id,null,'mentor'));
create policy submit on submissions for insert to authenticated with check(student_id=auth.uid() and eeon_internal.can_lesson(lesson_id,null,'student'));
create policy attach on files for insert to authenticated with check(user_id=auth.uid() and (eeon_internal.can_lesson(lesson_id,'approved') or (assignment_id is not null and eeon_internal.can_lesson(lesson_id,'completed'))));
grant insert(lesson_id,user_id,body) on messages to authenticated;
grant insert(lesson_id,mentor_id,body) on session_notes to authenticated;
grant insert(lesson_id,mentor_id,title,due_at) on assignments to authenticated;
grant insert(lesson_id,assignment_id,student_id,body) on submissions to authenticated;
grant insert(file_id,lesson_id,user_id,path,assignment_id,mime,bytes) on files to authenticated;
create policy my_blocks on blocks for select to authenticated using(blocker_id=auth.uid());
create policy block_party on blocks for insert to authenticated with check(blocker_id=auth.uid() and exists(select from lessons l join matches m using(match_id) where l.lesson_id=blocks.lesson_id and blocked_id in(m.student_id,m.mentor_id)));
grant select,insert(lesson_id,blocker_id,blocked_id) on blocks to authenticated;
create policy activity on mentor_activities for select to authenticated using(mentor_id=auth.uid() or eeon_internal.has_role('admin'));
create policy submit_activity on mentor_activities for insert to authenticated with check(mentor_id=auth.uid() and eeon_internal.can_lesson(lesson_id,'completed','mentor'));
create policy incentive on mentor_incentives for select to authenticated using(exists(select from mentor_activities a where a.activity_id=mentor_incentives.activity_id));
grant select,insert(lesson_id,mentor_id) on mentor_activities to authenticated;
grant select on mentor_incentives to authenticated;

create policy read_posts on posts for select to authenticated using(not hidden);
create policy read_comments on comments for select to authenticated using(not hidden and exists(select from posts p where p.post_id=comments.post_id));
create policy react on post_reactions for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid() and exists(select from posts p where p.post_id=post_reactions.post_id));
create policy author on posts for all to authenticated using(not hidden and user_id=auth.uid()) with check(not hidden and user_id=auth.uid());
create policy author on comments for all to authenticated using(not hidden and user_id=auth.uid() and exists(select from posts p where p.post_id=comments.post_id)) with check(not hidden and user_id=auth.uid() and exists(select from posts p where p.post_id=comments.post_id));
grant select,insert(user_id,body),update(body),delete on posts to authenticated;
grant select,insert(post_id,user_id,body),update(body),delete on comments to authenticated;
grant select,insert(post_id,user_id),delete on post_reactions to authenticated;
create policy assigned on tickets for select to authenticated using(assigned_to=auth.uid() and eeon_internal.has_role('admin'));
create policy ask on tickets for insert to authenticated with check(user_id=auth.uid());
grant insert(user_id,body) on tickets to authenticated;
create policy save on bookmarks for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid() and exists(select from opportunities o where o.opportunity_id=bookmarks.opportunity_id));
grant insert(user_id,opportunity_id),delete on bookmarks to authenticated;
create policy notices on announcements for select to authenticated using(visible and (audience='all' or eeon_internal.has_role(audience)));
create policy assigned on flags for select to authenticated using(reporter_id=auth.uid() or (assigned_to=auth.uid() and eeon_internal.has_role('admin')));
create policy flag on flags for insert to authenticated with check(reporter_id=auth.uid() and (lesson_id is null or eeon_internal.can_lesson(lesson_id)));
create policy issues on data_error_reports for select to authenticated using(reporter_id=auth.uid() or eeon_internal.has_role('admin'));
create policy report on data_error_reports for insert to authenticated with check(reporter_id=auth.uid());
grant select on announcements,flags,data_error_reports to authenticated;
grant insert(reporter_id,post_id,comment_id,lesson_id,reason) on flags to authenticated;
grant insert(reporter_id,target_type,target_id,reason) on data_error_reports to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('eeon-lessons','eeon-lessons',false,10485760,array['image/png','image/jpeg','application/pdf']);
do $$begin
 if not exists(select from pg_class where oid='storage.objects'::regclass and relrowsecurity) then raise exception 'Storage RLS required';end if;
end$$;
create policy eeon_download on storage.objects for select to authenticated using(bucket_id='eeon-lessons' and exists(select from public.files f where f.path=name));
create policy eeon_no_anon on storage.objects as restrictive for all to anon using(bucket_id<>'eeon-lessons') with check(bucket_id<>'eeon-lessons');
create policy eeon_private_read on storage.objects as restrictive for select to authenticated using(bucket_id<>'eeon-lessons' or exists(select from public.files f where f.path=name));
create policy eeon_private_insert on storage.objects as restrictive for insert to authenticated with check(bucket_id<>'eeon-lessons' or exists(select from public.files f where f.path=name and f.user_id=auth.uid() and (f.assignment_id is not null or eeon_internal.can_lesson(f.lesson_id,'approved'))));
create policy eeon_no_replace on storage.objects as restrictive for update to public using(bucket_id<>'eeon-lessons') with check(bucket_id<>'eeon-lessons');
create policy eeon_no_remove on storage.objects as restrictive for delete to public using(bucket_id<>'eeon-lessons');
create policy eeon_upload on storage.objects for insert to authenticated with check(bucket_id='eeon-lessons' and exists(select from public.files f where f.path=name and f.user_id=auth.uid() and (f.assignment_id is not null or eeon_internal.can_lesson(f.lesson_id,'approved'))));