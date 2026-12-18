import 'server-only';

export type Facts=Record<string,unknown>;
export type AiCase={case_id:string;summary:Facts;owner_id?:string;source_id?:string};
export type Traits={math_score?:number;language_score?:number;achievement?:string;style?:string;interests:string[];goals:string[]};
export const text=(v:unknown)=>typeof v==='string'?v.trim():'';
export const tokens=(v:unknown):string[]=>Array.isArray(v)?v.flatMap(tokens):
  text(v).normalize('NFKC').toLowerCase().split(/[\s,·|/]+/).filter(Boolean);
function similarity(a:unknown,b:unknown){
  const x=new Set(tokens(a)),y=new Set(tokens(b));
  if(!x.size||!y.size)return null;
  return [...x].filter(k=>y.has(k)).length/new Set([...x,...y]).size;
}
function number(v:unknown){
  if(typeof v!=='number'&&!/^\d{1,3}(\.\d+)?$/.test(text(v)))return null;
  return Number(v)>=0&&Number(v)<=100?Number(v):null;
}
const mean=(a:number[])=>a.reduce((s,n)=>s+n,0)/a.length;
const round=(n:number)=>Math.round(n*1e6)/1e6;
function level(input:Traits,row:Facts){
  const values:number[]=[];
  const scores:number[]=[];
  for(const k of ['math_score','language_score'] as const){
    const a=number(input[k]),b=number(row[k]);
    if(b!==null){
      scores.push(b);
      if(a!==null)values.push(1-Math.abs(a-b)/100);
    }
  }
  if(values.length)return mean(values);
  const overall=number(input.achievement);
  if(overall!==null&&scores.length)return 1-Math.abs(overall-mean(scores))/100;
  return similarity(input.achievement,row.achievement);
}
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
export function rankCases(rows:AiCase[],input:Traits,uid:string){
  const ids=new Set<string>(),seen=new Set<string>();
  const pool=[];
  const isOwn=(c:AiCase)=>[c.owner_id,c.summary.user_id,c.summary.owner_id,c.summary.student_id,c.case_id].includes(uid);
  const fingerprint=(r:Facts)=>JSON.stringify(['math_score','language_score','achievement','style','interests','goal','career_group','major','activity']
    .map(k=>[...new Set(tokens(typeof r[k]==='number'?String(r[k]):r[k]))].sort()));
  // Also exclude re-imported copies of the user's own case.
  for(const c of rows)if(isOwn(c)){seen.add(fingerprint(c.summary));ids.add(c.case_id)}
  for(const c of [...rows].sort((a,b)=>compare(a.case_id,b.case_id))){
    const r=c.summary,signature=fingerprint(r);
    if(!c.case_id||ids.has(c.case_id)||seen.has(signature))continue;
    const components={성취도:level(input,r),성향:similarity(input.style,r.style),관심:similarity(input.interests,r.interests),목표:similarity(input.goals,r.goal)};
    const entries=Object.entries(components).filter((p):p is [string,number]=>p[1]!==null);
    if(!entries.length)continue;
    ids.add(c.case_id);seen.add(signature);
    const score=round(mean(entries.map(([,v])=>v)));
    const reasons=entries.filter(([,v])=>v>0).map(([k])=>k);
    pool.push({case_id:c.case_id,source_id:c.source_id||c.case_id,score,components,
      reason:reasons.length?reasons.join('·')+'에서 공통점을 찾았어요.':'비교한 항목에서 공통점이 없어요.',
      summary:{career_group:text(r.career_group),goal:text(r.goal),major:text(r.major),activity:text(r.activity),style:text(r.style)}});
  }
  return pool.sort((a,b)=>b.score-a.score||compare(a.case_id,b.case_id)).slice(0,5);
}
export function groups(rows:ReturnType<typeof rankCases>){
  const result=new Map<string,{name:string;score:number;cases:typeof rows}>();
  for(const row of rows){
    const name=row.summary.career_group;
    if(!name||row.score<=0)continue;
    const group=result.get(name)??{name,score:0,cases:[]};
    group.score=round(group.score+row.score);
    group.cases.push(row);
    result.set(name,group);
  }
  return [...result.values()].sort((a,b)=>b.score-a.score||compare(a.name,b.name));
}
