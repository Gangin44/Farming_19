-- 조회 전용. 첫 SQL에 입력했던 UID를 같은 순서로 아래 null 다섯 곳에 각각 'UID'로 붙여 넣으세요.
-- 결과는 계정 별칭과 문제 이름, 전체 개수만 보여 줍니다. UID나 이메일은 공유하지 마세요.
with slots(n,slot,kind,uid) as (values
  (1,'student_id','student',null::uuid),
  (2,'mentor_id_input','mentor',null::uuid),
  (3,'admin_id','admin',null::uuid),
  (4,'student_b','student',null::uuid),
  (5,'mentor_b','mentor',null::uuid)
), checks as (
  select s.n,s.slot,case
    when s.uid is null then 'UID_MISSING'
    when count(*) over (partition by s.uid)>1 then 'UID_DUPLICATE'
    when u.id is null then 'AUTH_NOT_FOUND'
    when u.email_confirmed_at is null then 'EMAIL_UNCONFIRMED'
    when p.user_id is null then 'OK_NEW'
    when p.role<>s.kind then 'ROLE_MISMATCH'
    when p.environment='production' then 'PRODUCTION_PROFILE'
    when not p.test_allowed then 'NOT_INVITED'
    else 'OK_EXISTING' end as result
  from slots s left join auth.users u on u.id=s.uid
    left join public.profiles p on p.user_id=s.uid
  union all
  select 6,'OTHER_PROFILES',count(*)::text from public.profiles p
    where not exists(select from slots s where s.uid=p.user_id)
  union all
  select 7,'PRODUCTION_PROFILES',count(*)::text from public.profiles where environment='production'
  union all
  select 8,'LIVE_CHECKS',count(*)::text from public.identity_checks where verification_method='provider_live'
)
select slot,result from checks order by n;
