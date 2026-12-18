set local search_path=public,extensions,pg_catalog;
create table matches(match_id uuid primary key default gen_random_uuid(),student_id uuid not null references profiles,mentor_id uuid not null references profiles,
 subject text not null,lesson_type text not null,starts_at timestamptz not null,ends_at timestamptz not null,check(starts_at<ends_at),check(student_id<>mentor_id),
 status text not null default 'requested' check(status in ('requested','accepted','approved','rejected','cancelled','completed')),
 created_at timestamptz not null default now(),
 exclude using gist(student_id with =,tstzrange(starts_at,ends_at,'[)') with &&) where(status in ('accepted','approved')),
 exclude using gist(mentor_id with =,tstzrange(starts_at,ends_at,'[)') with &&) where(status in ('accepted','approved')));
create unique index active_match on matches(student_id,mentor_id,subject,starts_at,ends_at) where status in ('requested','accepted','approved');
create table match_history(event_id uuid primary key default gen_random_uuid(),match_id uuid not null references matches,actor_id uuid not null references profiles,
 previous text,status text not null,created_at timestamptz not null default clock_timestamp());
create table lessons(lesson_id uuid primary key default gen_random_uuid(),match_id uuid not null unique references matches,settings jsonb not null default '{}',created_at timestamptz not null default now());
create table messages(message_id uuid primary key default gen_random_uuid(),lesson_id uuid not null references lessons,user_id uuid not null references profiles,body text not null,created_at timestamptz not null default now());
create table session_notes(note_id uuid primary key default gen_random_uuid(),lesson_id uuid not null references lessons,mentor_id uuid not null references profiles,body text not null,created_at timestamptz not null default now());
create table assignments(assignment_id uuid primary key default gen_random_uuid(),lesson_id uuid not null references lessons,mentor_id uuid not null references profiles,
 title text not null,due_at timestamptz,unique(assignment_id,lesson_id),created_at timestamptz not null default now());
create table submissions(submission_id uuid primary key default gen_random_uuid(),lesson_id uuid not null references lessons,assignment_id uuid not null,student_id uuid not null references profiles,
 body text,foreign key(assignment_id,lesson_id) references assignments(assignment_id,lesson_id),unique(submission_id,lesson_id),created_at timestamptz not null default now());
create table files(file_id uuid primary key default gen_random_uuid(),lesson_id uuid not null references lessons,user_id uuid not null references profiles,
 assignment_id uuid,foreign key(assignment_id,lesson_id) references assignments(assignment_id,lesson_id),path text not null unique,
 check(path=lesson_id::text||'/'||user_id::text||'/'||file_id::text),mime text not null check(mime in ('application/pdf','image/png','image/jpeg')),
 bytes int not null check(bytes between 1 and 10485760),created_at timestamptz not null default now());
create table feedback(feedback_id uuid primary key default gen_random_uuid(),lesson_id uuid not null references lessons,submission_id uuid not null unique,
 foreign key(submission_id,lesson_id) references submissions(submission_id,lesson_id),mentor_id uuid not null references profiles,score int not null check(score between 0 and 100),body text,
 revision int not null default 1 check(revision>0),unique(feedback_id,lesson_id),created_at timestamptz not null default now());
create table feedback_revisions(revision_id uuid primary key default gen_random_uuid(),lesson_id uuid not null references lessons,feedback_id uuid not null,
 foreign key(feedback_id,lesson_id) references feedback(feedback_id,lesson_id),revision int not null,unique(feedback_id,revision),previous_score int,score int not null,
 evaluator_id uuid not null references profiles,body text,created_at timestamptz not null default clock_timestamp());
create table reviews(review_id uuid primary key default gen_random_uuid(),lesson_id uuid not null unique references lessons,student_id uuid not null references profiles,
 mentor_id uuid not null references profiles,rating int not null check(rating between 1 and 5),comment text,reviewed_comment text,created_at timestamptz not null default now());
create table blocks(block_id uuid primary key default gen_random_uuid(),lesson_id uuid not null references lessons,blocker_id uuid not null references profiles,
 blocked_id uuid not null references profiles,check(blocker_id<>blocked_id),unique(blocker_id,blocked_id),created_at timestamptz not null default now());
create table mentor_activities(activity_id uuid primary key default gen_random_uuid(),lesson_id uuid not null unique references lessons,mentor_id uuid not null references profiles,
 certified_by uuid references profiles,certified_at timestamptz,created_at timestamptz not null default now());
create table mentor_incentives(incentive_id uuid primary key default gen_random_uuid(),activity_id uuid not null unique references mentor_activities,amount numeric(12,2) not null check(amount>=0),
 updated_by uuid not null references profiles,created_at timestamptz not null default now());
create table incentive_history(change_id uuid primary key default gen_random_uuid(),incentive_id uuid not null references mentor_incentives,actor_id uuid not null references profiles,
 previous_amount numeric(12,2),amount numeric(12,2) not null,created_at timestamptz not null default now());
create table posts(post_id uuid primary key default gen_random_uuid(),user_id uuid not null references profiles,body text not null,hidden boolean not null default false,created_at timestamptz not null default now());
create table comments(comment_id uuid primary key default gen_random_uuid(),post_id uuid not null references posts,user_id uuid not null references profiles,body text not null,hidden boolean not null default false,created_at timestamptz not null default now());
create table post_reactions(reaction_id uuid primary key default gen_random_uuid(),post_id uuid not null references posts,user_id uuid not null references profiles,unique(post_id,user_id),created_at timestamptz not null default now());
create table flags(flag_id uuid primary key default gen_random_uuid(),reporter_id uuid not null references profiles,post_id uuid references posts,comment_id uuid references comments,
 lesson_id uuid references lessons,check(num_nonnulls(post_id,comment_id,lesson_id)=1),reason text not null,status text not null default 'open',assigned_to uuid references profiles,
 purpose text check(purpose in ('safety','help')),expires_at timestamptz,scope_from timestamptz,scope_until timestamptz,created_at timestamptz not null default now());
create table data_error_reports(data_error_report_id uuid primary key default gen_random_uuid(),target_type text not null,target_id uuid not null,reporter_id uuid not null references profiles,
 reason text not null,status text not null default 'open',resolved_by uuid references profiles,created_at timestamptz not null default now());
create table resumes(resume_id uuid primary key default gen_random_uuid(),user_id uuid not null references profiles,body jsonb not null,created_at timestamptz not null default now());
create table payment_history(payment_id uuid primary key default gen_random_uuid(),user_id uuid not null references profiles,amount numeric(12,2) not null,created_at timestamptz not null default now());
create table notifications(notification_id uuid primary key default gen_random_uuid(),user_id uuid not null references profiles,kind text not null,source_id uuid not null,read_at timestamptz,
 unique(user_id,kind,source_id),created_at timestamptz not null default now());
create table settings(setting_id uuid primary key default gen_random_uuid(),user_id uuid not null unique references profiles,preferences jsonb not null,created_at timestamptz not null default now());
create table tickets(ticket_id uuid primary key default gen_random_uuid(),user_id uuid not null references profiles,assigned_to uuid references profiles,body text not null,answer text,created_at timestamptz not null default now());
create table announcements(announcement_id uuid primary key default gen_random_uuid(),audience text not null,body text not null,visible boolean not null default false,created_at timestamptz not null default now());
create table import_runs(import_run_id uuid primary key default gen_random_uuid(),source_id uuid references sources,status text not null,summary jsonb,created_at timestamptz not null default now());
create table audit_logs(audit_id uuid primary key default gen_random_uuid(),actor_id uuid not null references profiles,action text not null,target_id uuid not null,result text not null,
 reason_code text not null check(reason_code ~ '^[a-z_]{1,32}$'),created_at timestamptz not null default clock_timestamp());
create table policy_reports(policy_report_id uuid primary key default gen_random_uuid(),region text not null,period text not null,group_size int not null check(group_size>=10),
 demand numeric not null,unique(region,period),created_at timestamptz not null default now());

-- Only relations created by 01. Record the allow-list for grant/policy verification.
create table eeon_internal.manifest(name regclass primary key);
insert into eeon_internal.manifest select unnest(array[
 'profiles','consents','identity_checks','mentor_profiles','availability','student_records','sources','opportunities','opportunity_sources','opportunity_versions','bookmarks',
 'resources','documents','chunks','admission_rules','cases','recommendations','recommendation_items','plans','tasks','study_logs','reports','ai_budgets','ai_usage_logs','ai_prompt_logs',
 'matches','match_history','lessons','messages','session_notes','files','assignments','submissions','feedback','feedback_revisions','reviews','blocks','mentor_activities','mentor_incentives',
 'incentive_history','posts','comments','post_reactions','flags','data_error_reports','resumes','payment_history','notifications','settings','tickets','announcements','import_runs','audit_logs','policy_reports']::regclass[]);
do $$declare r record; begin
 for r in select name from eeon_internal.manifest loop
  execute format('alter table %s enable row level security',r.name);
  execute format('revoke all on %s from anon,authenticated,public',r.name);
 end loop;
 for r in select distinct c.conrelid as t,a.attname as col from pg_constraint c join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1]
 where c.contype='f' and c.conrelid in (select name from eeon_internal.manifest)
 and not exists(select 1 from pg_index i where i.indrelid=c.conrelid and i.indkey[0]=a.attnum and i.indpred is null) loop
  execute format('create index on %s (%I)',r.t::regclass,r.col);
 end loop;
end$$;