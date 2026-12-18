// Count reviewed program-round identities only. Do not infer eligibility from row counts.
const publicSource=url=>{
 if(!URL.canParse(url))return false;
 const u=new URL(url);
 return u.protocol==='https:'&&!u.username&&!u.password&&!u.hostname.endsWith('.invalid');
};
export function countOpportunities(rows,at=new Date()){
 const verified=new Set(),open=new Set();
 const excluded={demo:0,college:0,review:0,duplicate:0};
 for(const r of rows){
  if(r.source_mode==='demo'){excluded.demo++;continue}
  if(r.audience==='college'){excluded.college++;continue}
  if(!['file','api'].includes(r.source_mode)||r.review!==false||r.audience!=='youth'||!r.opportunity_id||
    !publicSource(r.source_url)||!r.source_updated_on||!r.version){excluded.review++;continue}
  if(verified.has(r.opportunity_id)){excluded.duplicate++;continue}
  verified.add(r.opportunity_id);
  if(publicSource(r.apply_url)&&r.eligibility&&!/미확인|확인 필요/.test(r.eligibility)&&r.region&&r.grade_min&&r.grade_max&&
    (r.opens_at?Date.parse(r.opens_at)<=+at:r.continuous)&&(r.continuous||Date.parse(r.closes_at)>=+at))open.add(r.opportunity_id);
 }
 return {unique:verified.size,open:open.size,excluded,target:1000,gap:Math.max(0,1000-verified.size)};
}
