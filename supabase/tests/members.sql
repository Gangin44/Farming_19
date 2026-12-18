\set ON_ERROR_STOP on
begin;
insert into auth.users(id) values('32000000-0000-4000-8000-000000000001');
set local role authenticated;
set local request.jwt.claim.sub='32000000-0000-4000-8000-000000000001';
do $$begin
 begin perform public.register_member('admin');raise exception 'role escalation';exception when raise_exception then if sqlerrm<>'forbidden' then raise;end if;end;
 perform public.register_member('student');
 if public.my_account()->'allowed'<>'[]'::jsonb then raise exception 'unknown age';end if;
 begin perform public.attest_identity(auth.uid(),'fixture','provider_live','14plus',now()+interval '1 day');raise exception 'self attest';exception when insufficient_privilege then null;end;
end$$;
reset role;
select public.attest_identity('32000000-0000-4000-8000-000000000001','fixture-child','provider_live','under14',now()+interval '1 day');
insert into eeon_internal.guardian_evidence(consent_id,child_id,provider_ref,verified_at,expires_at)
select consent_id,user_id,'fixture-guardian',now(),now()+interval '1 hour' from public.consents where user_id='32000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$begin
 if public.my_account()->'allowed'<>'[]'::jsonb then raise exception 'before guardian';end if;
 perform public.member_consent('verify_guardian','profile');
 if public.my_account()->'allowed'<>'["profile"]'::jsonb then raise exception 'purpose mismatch';end if;
 perform public.member_consent('withdraw_consent','profile');
 if public.my_account()->'allowed'<>'[]'::jsonb then raise exception 'revocation failed';end if;
end$$;
rollback;