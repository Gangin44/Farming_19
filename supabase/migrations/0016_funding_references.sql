-- Read-only public file projection, not an approval or recommendation candidate.
create or replace function public.funding_references(cmd jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; pos int:=greatest(0,(cmd->>'cursor')::int);
begin
 if not eeon_internal.has_role('student') then raise exception 'forbidden';end if;
 with pool as materialized (
  select o.opportunity_id,o.title,o.kind,o.payload,s.agency,s.dataset_id,s.external_id,s.url,s.terms,s.version,
    s.reference_date,(s.collected_at at time zone 'Asia/Seoul')::date collected
  from public.opportunities o join public.sources s using(source_id)
  where o.review_required and o.payload->>'review'='true' and s.source_mode='file'
   and s.agency='한국장학재단' and s.dataset_id in ('15116988','15028252') and s.reference_date is not null
   and s.url='https://www.data.go.kr/data/'||s.dataset_id||'/fileData.do'
   and (cmd->>'id' is null or o.opportunity_id=(cmd->>'id')::uuid)
   and (cmd->>'category' is null or o.kind=cmd->>'category')
   and (coalesce(cmd->>'scope','all')='all' or cmd->>'scope'=case s.dataset_id when '15028252' then 'college' else 'school' end)
   and strpos(lower(concat_ws(' ',o.title,s.agency,o.payload#>>'{metadata,agency}',o.payload->>'benefit')),lower(left(coalesce(cmd->>'query',''),100)))>0
 ), page as (
  select *,jsonb_build_object('provider',agency,'dataset_id',dataset_id,'external_id',external_id,'source_mode','file',
   'source_url',url,'terms',terms,'version',version,'source_updated_on',reference_date,'collected_on',collected) as src
  from pool order by reference_date desc,opportunity_id limit 30 offset pos
 ) select jsonb_build_object('total',(select count(*) from pool),'items',coalesce(jsonb_agg(src||jsonb_build_object(
  'opportunity_id',opportunity_id,'title',title,'category',kind,'sources',jsonb_build_array(src),'review',true,'referenceOnly',true,
  'metadata',jsonb_build_object('agency',payload#>>'{metadata,agency}'),'benefit',payload->>'benefit','eligibility',payload->>'eligibility',
  'starts_on',payload->>'starts_on','ends_on',payload->>'ends_on','grade_min','','grade_max','','region','','apply_url','',
  'saved',false,'candidate',false,'status','미심사 · 확인 필요','questions',jsonb_build_array('현재 모집 여부와 신청 자격은 운영기관에서 확인하세요.'))
  order by reference_date desc,opportunity_id),'[]'::jsonb)) into result from page;
 return result;
end$$;
revoke all on function public.funding_references(jsonb) from public,anon;
grant execute on function public.funding_references(jsonb) to authenticated;
notify pgrst,'reload schema';