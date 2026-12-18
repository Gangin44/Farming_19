create schema if not exists extensions;
create extension if not exists vector with schema extensions;
create extension if not exists btree_gist with schema extensions;
set local search_path = public, extensions, pg_catalog;
create schema eeon_internal;
revoke all on schema eeon_internal from public, anon, authenticated;

create table profiles(
 user_id uuid primary key references auth.users(id), role text not null check(role in ('student','mentor','admin')),
 display_name text, age_band text not null default 'unknown' check(age_band in ('unknown','under14','14plus')),
 age_checked_at timestamptz, age_recheck_at timestamptz check(age_checked_at<age_recheck_at),
 environment text not null default 'production' check(environment in ('production','test_only')), test_allowed boolean not null default false,
 created_at timestamptz not null default now());
create table consents(consent_id uuid primary key default gen_random_uuid(),user_id uuid not null references profiles,
 purpose text not null,version text not null,guardian_verified_at timestamptz,revoked_at timestamptz,created_at timestamptz not null default now());
create unique index active_consent on consents(user_id,purpose) where revoked_at is null;
create table identity_checks(identity_check_id uuid primary key default gen_random_uuid(),user_id uuid not null references profiles,
 environment text not null, verification_method text not null check(verification_method in ('provider_live','provider_test','admin_verified','demo_mock')),
 status text not null,verified_at timestamptz,expires_at timestamptz,provider_ref text unique,created_at timestamptz not null default now());
create index identity_by_user on identity_checks(user_id,environment,expires_at);
create table mentor_profiles(mentor_id uuid primary key references profiles,major text,subjects text[],experience text,evidence_ref text,
 verification_status text not null default 'pending' check(verification_status in ('pending','verified','rejected')),created_at timestamptz not null default now());
create table availability(availability_id uuid primary key default gen_random_uuid(),mentor_id uuid not null references mentor_profiles,
 starts_at timestamptz not null,ends_at timestamptz not null,check(starts_at<ends_at),unique(mentor_id,starts_at,ends_at),created_at timestamptz not null default now());
create table student_records(record_id uuid primary key default gen_random_uuid(),student_id uuid not null references profiles,
 goal text not null check(length(trim(goal)) between 1 and 200),details jsonb not null default '{}',share_goal boolean not null default false,created_at timestamptz not null default now());

create table sources(source_id uuid primary key default gen_random_uuid(),agency text not null,url text not null,terms text not null,
 collected_at timestamptz not null,version text not null,created_at timestamptz not null default now());
create table opportunities(opportunity_id uuid primary key default gen_random_uuid(),source_id uuid not null references sources,
 title text not null,kind text not null,target jsonb,region text,opens_at timestamptz,closes_at timestamptz,original_date text,time_specified boolean not null default false,
 apply_url text,review_required boolean not null default true,created_at timestamptz not null default now());
create index opportunity_filter on opportunities(region,kind,closes_at);
create table opportunity_sources(opportunity_source_id uuid primary key default gen_random_uuid(),canonical_id uuid not null references opportunities,
 source_id uuid not null references sources,provider text not null,dataset_id text not null,external_id text not null,unique(provider,dataset_id,external_id),created_at timestamptz not null default now());
create table opportunity_versions(opportunity_version_id uuid primary key default gen_random_uuid(),opportunity_source_id uuid not null references opportunity_sources,
 version text not null,snapshot jsonb not null,unique(opportunity_source_id,version),created_at timestamptz not null default now());
create table bookmarks(bookmark_id uuid primary key default gen_random_uuid(),user_id uuid not null references profiles,opportunity_id uuid not null references opportunities,unique(user_id,opportunity_id),created_at timestamptz not null default now());
create table resources(resource_id uuid primary key default gen_random_uuid(),source_id uuid not null references sources,
 kind text not null check(kind in ('기관','지역집계','학습자료','학과','직업','대학','자격')),title text not null,metadata jsonb not null default '{}',created_at timestamptz not null default now());
create index resources_meta on resources using gin(metadata);
create table documents(document_id uuid primary key default gen_random_uuid(),source_id uuid not null references sources,resource_id uuid references resources,
 version text not null,body text not null,embedding_allowed boolean not null default false,created_at timestamptz not null default now());
create table chunks(chunk_id uuid primary key default gen_random_uuid(),document_id uuid not null references documents,source_id uuid not null references sources,
 version text not null,body text not null,model text not null,dimensions int not null check(dimensions>0),content_hash text not null,
 embedding vector,check(vector_dims(embedding)=dimensions),unique(model,dimensions,content_hash),created_at timestamptz not null default now());
create table admission_rules(admission_rule_id uuid primary key default gen_random_uuid(),source_id uuid not null references sources,
 school_year int not null,school text not null,department text not null,track text not null,requirements jsonb not null,original text not null,
 version text not null,location text not null,collected_at timestamptz not null,material_type text not null,created_at timestamptz not null default now());
create index admissions_filter on admission_rules(school_year,school,department,track);
create table cases(case_id uuid primary key default gen_random_uuid(),synthetic boolean not null,summary jsonb not null,created_at timestamptz not null default now());
create table recommendations(recommendation_id uuid primary key default gen_random_uuid(),user_id uuid not null references profiles,model text not null,
 kind text not null,created_at timestamptz not null default now());
create table recommendation_items(item_id uuid primary key default gen_random_uuid(),recommendation_id uuid not null references recommendations,
 source_id uuid references sources,case_id uuid references cases,weight numeric,slot int,opportunity_id uuid references opportunities,resource_id uuid references resources,
 check(num_nonnulls(case_id,opportunity_id,resource_id)=1),check((case_id is null and slot is null) or (case_id is not null and slot is not null and slot between 1 and 5 and weight is not null)),
 unique(recommendation_id,slot),unique(recommendation_id,case_id),unique(recommendation_id,opportunity_id),created_at timestamptz not null default now());
create table plans(plan_id uuid primary key default gen_random_uuid(),student_id uuid not null references profiles,goal text not null,track text,exam_date date,
 unique(plan_id,student_id),created_at timestamptz not null default now());
create table tasks(task_id uuid primary key default gen_random_uuid(),student_id uuid not null references profiles,plan_id uuid,
 foreign key(plan_id,student_id) references plans(plan_id,student_id),source_opportunity_id uuid references opportunities,source_resource_id uuid references resources,
 title text not null,due_at timestamptz,completed_at timestamptz,unique(task_id,student_id),created_at timestamptz not null default now());
create table study_logs(study_log_id uuid primary key default gen_random_uuid(),student_id uuid not null references profiles,task_id uuid,
 foreign key(task_id,student_id) references tasks(task_id,student_id),minutes int check(minutes>=0),result jsonb,created_at timestamptz not null default now());
create table reports(report_id uuid primary key default gen_random_uuid(),student_id uuid not null references profiles,progress jsonb,created_at timestamptz not null default now());

create table ai_budgets(budget_id uuid primary key default gen_random_uuid(),team text not null,period text not null,unique(team,period),
 limit_usd numeric(18,9) not null check(limit_usd between 0 and 100000000),reserved_usd numeric(18,9) not null default 0 check(reserved_usd>=0),
 settled_usd numeric(18,9) not null default 0 check(settled_usd>=0),check(reserved_usd+settled_usd<=limit_usd),created_at timestamptz not null default now());
create table ai_usage_logs(usage_id uuid primary key default gen_random_uuid(),request_id uuid not null unique,budget_id uuid not null references ai_budgets,
 user_id uuid not null references profiles,operation_id uuid not null,model text not null,reserved_usd numeric(18,9) not null check(reserved_usd>0),
 actual_usd numeric(18,9) check(actual_usd between 0 and reserved_usd),input_tokens int,output_tokens int,status text not null check(status in ('reserved','settled')),
 evidence_ids uuid[],duration_ms int,synthetic boolean not null default false,created_at timestamptz not null default now());
create table ai_prompt_logs(prompt_id uuid primary key default gen_random_uuid(),request_id uuid not null references ai_usage_logs(request_id),
 task_id uuid not null,task_type text not null,instruction_version text not null,sequence int not null,system_prompt text,user_prompt text,messages jsonb not null check(jsonb_typeof(messages)='array'),
 response_id text,unique(request_id,sequence),created_at timestamptz not null default now());