import 'server-only';
import {z} from 'zod';
import {Failure,uuid} from '@/lib/contracts';
import {koreaDay,steps} from '@/lib/support';
import {activity,analyze,feedback,progress,recalculate,scenario,simulate,study,survey,todayClasses,type Summary,type Rule} from '@/lib/learning';
import {allowedAlert,type Pref} from '@/lib/social';
import {nextWork,type Score} from '@/lib/classroom';
import {usesPublished} from './catalog/published.mjs';
import {tags} from './ai/provider';
import {aiRecommendationsInput,type AiRecommendationsInput,type RecommendationResult} from './ai';
import type {Store} from './store';
export const schoolClock=()=>process.env.APP_MODE==='demo'&&process.env.EEON_TEST_DB&&!usesPublished()?new Date('2026-12-18T03:00:00Z'):new Date();
export async function readLearning(store:Store){
  if(store.me.role!=='student'||!store.rpc)throw new Failure('forbidden');
  const state=await store.rpc('learning_action',{cmd:{op:'read'}}) as Summary;
  const scores=await store.rpc('lesson_action',{cmd:{op:'scores'}}) as Score[];
  state.logs.push(...scores.map(x=>({study_log_id:x.feedback_id,kind:'교과' as const,subject:x.subject,assessment:true,minutes:0,day:x.day,score:x.score,reflection:x.understanding+' · '+x.body})));
  const latest=new Map(scores.map(x=>[x.subject,x]));
  const practice=[...latest.values()].map(x=>({...x,title:nextWork(x)}));
  const alerts=await store.rpc('lesson_action',{cmd:{op:'alerts'}}) as Summary['notifications'];
  state.notifications.unshift(...alerts.filter(a=>!state.notifications.some(n=>n.source_id===a.source_id&&n.kind===a.kind)));
  const prefs=await store.rpc('social_action',{cmd:{op:'settings'}}) as Pref;
  state.notifications=state.notifications.filter(n=>allowedAlert(prefs,n.kind));
  return {...state,practice};
}
export function recommendationInputs(summary:Summary,interests?:string){
  const subjects=analyze(summary.logs);
  const score=(s:string)=>subjects.find(x=>x.subject===s)?.score??undefined;
  const extra=tags([summary.record?.concern,summary.record?.notes].join(' '));
  return {...(extra.length&&interests?{interests:[interests,...extra.slice(0,9)]}:{}),style:summary.record?.style,math_score:score('수학'),language_score:score('국어')};
}
type Recommend=(input:AiRecommendationsInput)=>Promise<RecommendationResult>;
export async function learningRoute(store:Store,method:string,path:string[],body:unknown,recommend:Recommend){
  const [name,id]=path;
  if(path.length>2||store.me.role!=='student'||!store.rpc)throw new Failure('forbidden');
  const me=await store.account.read();
  const p=me.profile;
  if(!me.allowed.includes('profile')||!p||!('goal' in p))throw new Failure('forbidden');
  const write=(op:string,data:object,tasks?:unknown[])=>store.rpc!('learning_action',{cmd:{op,id,data,tasks}});
  if(id)uuid.parse(id);
  const change=method==='PATCH'&&id||method==='POST'&&!id;
  if(change&&name==='study_logs'){
    const row=study.parse(body);
    const result=await write('log',row) as {study_log_id:string};
    return {...result,feedback:feedback(row)};
  }
  if(change&&name==='student_records')return write('survey',survey.parse(body));
  if(change&&name==='tasks'){
    if(id)return write('edit',activity.omit({source_resource_id:true}).partial().extend({done:z.boolean().optional()}).refine(o=>Object.keys(o).length>0).parse(body));
    const item=activity.parse(body);
    if(item.source_resource_id){
      const source=(await store.catalog({op:'resources'}) as {id:string;title:string}[]).find(x=>x.id===item.source_resource_id);
      if(!source)throw new Failure('not_found');
      item.title=source.title;
    }
    return write('task',item);
  }
  const state=await readLearning(store);
  const today=koreaDay(schoolClock());
  if(method==='GET'&&!id){
    if(name==='home'||name==='reports'){
      const levels=analyze(state.logs);
      const weak=levels.filter(l=>l.score!==null).sort((a,b)=>a.score!-b.score!)[0];
      const subject=weak?.subject;
      const mentors=await store.account.mentors();
      return {...state,today,levels,subject,mentors,comparison:recalculate(state.plan,state.logs),
        progress:progress(state.tasks),classes:todayClasses(state.calendar,today),due:state.tasks.filter(t=>!t.done&&t.day===today),
        summary:[p.goal,p.interests,p.achievement,subject&&subject+' '+weak.level,state.record?.style,state.record?.concern].filter(Boolean).join(' · ')};
    }
    const items=({student_records:state.record?[state.record]:[],study_logs:state.logs,plans:state.plan?[state.plan]:[],tasks:state.tasks} as Record<string,unknown[]>)[name];
    if(items)return {items,total:items.length,next_cursor:null};
  }
  if(change&&(name==='plans'||name==='simulations')){
    const rules=await store.catalog({op:'admission_rules'}) as Rule[];
    const materials=await store.catalog({op:'resources'}) as {kind:string;subject?:string}[];
    const run=(s:z.infer<typeof scenario>)=>simulate(s,state.logs,rules,materials.filter(r=>r.kind==='학습자료'));
    if(name==='simulations'&&!id){
      const input=z.strictObject({base:scenario,change:scenario}).parse(body);
      return {base:run(input.base),change:run(input.change),practice:state.practice,comparison:recalculate(state.plan,state.logs)};
    }
    const {request_id,...plan}=scenario.extend({request_id:z.uuid().optional()}).parse(body);
    const preview=run(plan);
    const candidates=await recommend(aiRecommendationsInput.parse({...recommendationInputs(state),goals:[plan.goal,plan.major].filter(Boolean),interests:[p.interests,plan.subject],request_id}));
    // A field name from a scholarship only supports exploration. Never cite it for a study duration or an admission rule.
    const field=candidates.majors.find(m=>m.title===plan.major);
    const practice=candidates.content.find(m=>m.kind==='학습자료'&&m.subject===plan.subject);
    const school=candidates.universities.find(m=>m.title===plan.school&&m.tuition);
    const publicRefs=[field,practice,undefined,school,undefined];
    const tasks=steps.map((step,i)=>{
      const ref=candidates.published?publicRefs[i]?.source_ids[0]:candidates.plan[i]?.source_id;
      const source=candidates.evidence.find(r=>r.source_id===ref);
      const action=[[plan.major,plan.goal,'직업 조사'].filter(Boolean).join(' '),plan.subject+' 주 '+plan.hours+'시간 연습',plan.major+' 관련 활동 기록',
        [plan.school,plan.major,plan.track,preview.evidence[0]?.criterion??'모집요강 확인 필요'].filter(Boolean).join(' '),plan.goal+' 준비 결과 점검'][i];
      const label=candidates.published&&i===3&&school?action+' · 평균등록금 확인':action;
      const days=plan.exam_date?Math.max(0,(Date.parse(plan.exam_date)-Date.parse(today))/86400000):28;
      const day=new Date(Date.parse(today)+Math.round(days*i/4)*86400000).toISOString().slice(0,10);
      return {stage:i+1,title:label+(source&&!label.includes(source.title)?' · '+source.title:''),day,source_id:source?.source_id,generated:true};
    });
    const saved=await write('plan',{...plan,forecast:preview.forecast,baseline_ids:preview.baseline_ids},tasks) as {plan_id:string};
    return {...saved,fallback:candidates.fallback,source_ids:candidates.published?[...new Set(tasks.flatMap(t=>t.source_id?[t.source_id]:[]))]:candidates.selected_ids};
  }
  throw new Failure('not_found');
}
export type Dashboard=Awaited<ReturnType<typeof readLearning>>&{today:string;levels:ReturnType<typeof analyze>;subject?:string;mentors:Awaited<ReturnType<Store['account']['mentors']>>;
 comparison:ReturnType<typeof recalculate>;progress:ReturnType<typeof progress>;classes:Summary['calendar'];due:Summary['tasks'];summary:string};
