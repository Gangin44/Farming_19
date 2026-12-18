-- Internal workers only. No authenticated/anon RPC grants.
create function eeon_internal.reserve_ai(bid uuid,rid uuid,uid uuid,op uuid,model_name text,cap numeric,synthetic_input boolean default false)
returns text language plpgsql security definer set search_path='' as $$
declare b public.ai_budgets; prior text; cost numeric(18,9):=ceil(cap*1000000000)/1000000000;begin
 select * into b from public.ai_budgets where budget_id=bid for update;
 if not found then raise exception 'unavailable';end if;
 select status into prior from public.ai_usage_logs where request_id=rid;
 if found then return prior;end if;
 if cost is null or cost<=0 or b.reserved_usd+b.settled_usd+cost>b.limit_usd then raise exception 'unavailable';end if;
 update public.ai_budgets set reserved_usd=reserved_usd+cost where budget_id=bid;
 insert into public.ai_usage_logs(request_id,budget_id,user_id,operation_id,model,reserved_usd,status,synthetic) values(rid,bid,uid,op,model_name,cost,'reserved',synthetic_input);
 return 'new';
end$$;
create function eeon_internal.settle_ai(bid uuid,rid uuid,cost numeric,inputs int,outputs int) returns text language plpgsql security definer set search_path='' as $$
declare u public.ai_usage_logs;begin
 perform 1 from public.ai_budgets where budget_id=bid for update;
 select * into u from public.ai_usage_logs where request_id=rid and budget_id=bid for update;
 if not found then raise exception 'not_found';end if;
 if u.status='settled' or cost is null then return u.status;end if;
 update public.ai_budgets set reserved_usd=reserved_usd-u.reserved_usd,settled_usd=settled_usd+cost where budget_id=bid;
 update public.ai_usage_logs set actual_usd=cost,input_tokens=inputs,output_tokens=outputs,status='settled' where request_id=rid;
 return 'settled';
end$$;
create function eeon_internal.synthetic_only() returns trigger language plpgsql set search_path='' as $$begin
 if not exists(select from public.ai_usage_logs where request_id=new.request_id and synthetic) then raise exception 'forbidden';end if;
 return new;
end$$;
create trigger prompt_gate before insert or update on ai_prompt_logs for each row execute function eeon_internal.synthetic_only();
create function eeon_internal.pay_activity(aid uuid,actor uuid,total numeric) returns void language plpgsql security definer set search_path='' as $$
declare old_total numeric; iid uuid;begin
 if not exists(select from public.profiles where user_id=actor and role='admin') then raise exception 'forbidden';end if;
 perform 1 from public.mentor_activities a join public.lessons l using(lesson_id) join public.matches m using(match_id)
 where a.activity_id=aid and a.certified_at is not null and a.certified_by is not null and m.status='completed' and a.mentor_id=m.mentor_id for update of a;
 if not found then raise exception 'invalid_state';end if;
 select amount into old_total from public.mentor_incentives where activity_id=aid for update;
 if old_total=total then return;end if;
 insert into public.mentor_incentives(activity_id,amount,updated_by) values(aid,total,actor) on conflict(activity_id) do update set amount=excluded.amount,updated_by=actor returning incentive_id into iid;
 insert into public.incentive_history(incentive_id,actor_id,previous_amount,amount) values(iid,actor,old_total,total);
end$$;
revoke execute on function eeon_internal.reserve_ai(uuid,uuid,uuid,uuid,text,numeric,boolean),eeon_internal.settle_ai(uuid,uuid,numeric,int,int),eeon_internal.pay_activity(uuid,uuid,numeric),eeon_internal.synthetic_only(),eeon_internal.recheck() from public,anon,authenticated;