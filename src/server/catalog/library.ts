import 'server-only';
import type {DatabaseSync} from 'node:sqlite';
import {Failure} from '@/lib/contracts';
import {statusFor,type Card,type Notice} from '@/lib/support';
import type {Command} from './service';

export function library(db:DatabaseSync,uid:string,cmd:Command){
  const {id,query='',category,scope,at,cursor=0,region='',grade=null}=cmd;
  if(!at)throw new Failure('invalid_input');
  const now=new Date(at);
  const where=["json_extract(payload,'$.source_mode') in ('file','api')"];
  const args:(string|number)[]=[uid];
  if(id){where.push('o.opportunity_id=?');args.push(id)}
  else{
    if(cmd.saved)where.push('b.user_id is not null');
    else where.push('c.source_id is not null');
    if(category){
      where.push("(o.category=? or exists(select 1 from json_each(payload,'$.metadata.topics') where value=?))");
      args.push(category,category);
    }
    if(scope==='college')where.push("json_extract(payload,'$.audience')='college'");
    if(scope==='school')where.push("json_extract(payload,'$.audience')<>'college'");
    if(cmd.onlyCurrent){
      where.push("(json_extract(payload,'$.opens_at')<=? or (json_extract(payload,'$.opens_at') is null and json_extract(payload,'$.continuous')=1))",
        "(json_extract(payload,'$.closes_at')>=? or json_extract(payload,'$.continuous')=1)");
      args.push(at,at);
    }
    if(cmd.candidate)where.push("json_extract(payload,'$.review')=0 and json_extract(payload,'$.audience')='youth' and c.source_id is not null");
    if(query){
      const fields=['provider','eligibility','benefit','metadata.agency','region'];
      where.push(`instr(lower(o.title||' '||${fields.map(k=>`coalesce(json_extract(payload,'$.${k}'),'')`).join("||' '||")}),lower(?))>0`);
      args.push(query);
    }
  }
  const sql=`select o.payload,b.user_id is not null saved,c.source_id is null archived
    from opportunities o left join bookmarks b on b.opportunity_id=o.opportunity_id and b.user_id=?
    left join current_sources c on c.source_id=o.source_id where ${where.join(' and ')}`;
  const items:Card[]=[];
  const refs=db.prepare('select snapshot from opportunity_sources join sources using(source_id) where canonical_id=?');
  for(const row of db.prepare(sql).iterate(...args)){
    const item=JSON.parse(String(row.payload)) as Notice;
    if(row.archived)item.review=true;
    const detail=statusFor(item,grade,region,now);
    if(cmd.candidate&&!detail.candidate)continue;
    const sources=id?refs.all(item.opportunity_id).map(v=>JSON.parse(String(v.snapshot))):[];
    items.push({...item,...detail,saved:!!row.saved,sources,archived:!!row.archived});
  }
  if(id){if(!items[0])throw new Failure('not_found');return items[0]}
  function rank(r:Card){
    if(r.archived)return 6;
    if(r.candidate)return 0;
    if(r.status==='마감')return 5;
    if(r.status==='접수 예정')return 4;
    if(r.status==='학년 불일치'||r.status==='지역 불일치'||r.audience==='college')return 3;
    return r.ends_on?1:2;
  }
  items.sort((a,b)=>rank(a)-rank(b)||(a.ends_on||'9999').localeCompare(b.ends_on||'9999')*(rank(a)===5?-1:1)
    ||a.opportunity_id.localeCompare(b.opportunity_id));
  const limit=30;
  return {items:items.slice(cursor,cursor+limit),total:items.length,next_cursor:cursor+limit<items.length?String(cursor+limit):null,
    grade,region,published:true,verified:items.filter(r=>!r.review&&r.audience==='youth').length,
    within_dates:items.filter(r=>!r.archived&&(r.opens_at?r.opens_at<=at:r.continuous)&&(r.continuous||!!r.closes_at&&r.closes_at>=at)).length};
}
