-- Read only. Check in the existing project's SQL Editor before making any changes.
-- Counts alone cannot establish that an account is a synthetic demo user.
select
 (select count(*) from auth.users where email_confirmed_at is not null) as confirmed_users,
 count(*) as profiles,
 count(*) filter (where environment = 'production') as production_profiles,
 count(*) filter (where environment = 'test_only' and test_allowed) as invited_profiles,
 (select count(*) from public.identity_checks where verification_method='provider_live') as live_checks,
 to_regprocedure('public.funding_references(jsonb)') is not null as has_0016,
 to_regprocedure('public.preview_mock_ready()') is not null as has_mock_sql
from public.profiles;
