import 'server-only';
import type {DatabaseSync} from 'node:sqlite';
import {usesPublished} from '../catalog/published.mjs';
import type {Command} from '../catalog/service';

// Normalized ISO dates are UTC. A date without an end time includes the last KST millisecond.
export function localCandidates(db:DatabaseSync,cmd:Command){
  const {grade,region='',at,cursor=0,limit=12}=cmd;
  if(!grade||!at)return {items:[],total:0,next_cursor:null};
  const where=`from opportunities o join sources s using(source_id)
    where ${usesPublished()?`json_extract(payload,'$.source_mode') in ('api','file') and exists(select 1 from current_sources c where c.source_id=o.source_id)`:`json_extract(payload,'$.source_mode')='demo'`}
      and json_extract(payload,'$.audience')='youth' and json_extract(payload,'$.review')=0
      and ? between cast(nullif(json_extract(payload,'$.grade_min'),'') as integer)
                and cast(nullif(json_extract(payload,'$.grade_max'),'') as integer)
      and exists(select 1 from json_each('['||replace(json_quote(json_extract(payload,'$.region')),'|','","')||']') r
        where r.value='전국' or (r.value<>'' and (?=r.value or substr(?,1,length(r.value)+1)=r.value||' ')))
      and (json_extract(payload,'$.opens_at')<=? or (json_extract(payload,'$.opens_at') is null and json_extract(payload,'$.continuous')=1))
      and (json_extract(payload,'$.closes_at')>=? or json_extract(payload,'$.continuous')=1)
      and coalesce(json_extract(payload,'$.apply_url'),'')<>''
      and coalesce(json_extract(payload,'$.eligibility'),'')<>''
      and json_extract(payload,'$.eligibility') not like '%미확인%'
      and json_extract(payload,'$.eligibility') not like '%확인 필요%'`;
  const params=[grade,region,region,at,at];
  const total=Number(db.prepare('select count(*) n '+where).get(...params)?.n);
  const items=db.prepare(`select o.payload,s.source_id ${where} order by o.opportunity_id limit ? offset ?`)
    .all(...params,limit,cursor).map(row=>({...JSON.parse(String(row.payload)),source_id:row.source_id}));
  return {items,total,next_cursor:cursor+limit<total?String(cursor+limit):null};
}
