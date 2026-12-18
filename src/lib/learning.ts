import {z} from 'zod';
import {koreaDay} from './support';
export const subject=z.string().trim().min(1).max(40);
const label=z.string().trim().min(1).max(200);
const day=z.iso.date();
export const survey=z.strictObject({goal:label,style:label,notes:z.string().trim().max(1500),concern:z.string().trim().max(500)});
export const study=z.strictObject({subject,day,minutes:z.number().int().min(0).max(1440),score:z.number().min(0).max(100).nullable(),
  kind:z.enum(['교과','논술','모의고사','학습']),reflection:z.string().trim().max(1000).default('')});
export const activity=z.strictObject({title:label,day,stage:z.number().int().min(1).max(5),source_resource_id:z.uuid().optional()});
export const scenario=z.strictObject({goal:label,school:z.string().trim().max(150),major:z.string().trim().max(150),
  track:z.enum(['수시','정시']),year:z.number().int().min(2000).max(2200),hours:z.number().min(0).max(168),
  subject,target:z.number().int().min(0).max(100),exam_date:day.nullable().default(null)});
export type Scenario=z.infer<typeof scenario>;
export type Log=z.infer<typeof study>&{study_log_id:string;assessment?:boolean};
export type Entry=z.infer<typeof activity>&{task_id:string;done:boolean;source_opportunity_id?:string;source_id?:string;generated?:boolean};
export type Rule={id:string;track:string;school:string;major:string;admission_year:string;criterion:string;source_url:string;source_mode:string;location:string;version:string;collected_on:string};
export type Summary={record:(z.infer<typeof survey>&{record_id:string})|null;logs:Log[];tasks:Entry[];
 plan:(Scenario&{plan_id:string;forecast:number|null;baseline_ids:string[]})|null;
 calendar:{subject:string;starts_at:string;ends_at:string;lesson_id:string}[];announcements:{body:string;created_at:string}[];
 notifications:{kind:string;source_id:string}[]};
export function todayClasses(calendar:Summary['calendar'],day:string){
  return calendar.filter(c=>koreaDay(new Date(c.starts_at))===day).sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at));
}
export function progress(tasks:Entry[]){
  const done=tasks.filter(t=>t.done).length;
  return {done,count:tasks.length,percent:tasks.length?Math.round(done*100/tasks.length):null,
    stage:tasks.length?Math.min(...tasks.filter(t=>!t.done).map(t=>t.stage),5):null};
}
export function analyze(logs:Log[]){
  const subjects=[...new Set(['국어','수학','영어',...logs.map(x=>x.subject)])];
  return subjects.map(subject=>{
    const points=logs.filter(x=>x.subject===subject&&x.score!=null).sort((a,b)=>a.day.localeCompare(b.day));
    const score=points.at(-1)?.score??null;
    const delta=points.length>1?Number((score!-points[0].score!).toFixed(2)):null;
    return {subject,score,points,delta,level:score===null?'미입력':score>=80?'강점':score<60?'기초 보완':'응용 연습',
      advice:score===null?'현재 점수를 기록해 보세요.':score>=80?'심화 문제로 풀이를 설명해 보세요.':score<60?'기본 개념을 정리하고 틀린 문제를 다시 풀어 보세요.':'유형별로 풀이를 비교해 보세요.'};
  });
}
export function feedback(log:z.infer<typeof study>){
  const focus={'교과':'틀린 문제에서 사용한 개념을 표시하세요.','논술':'주장에 근거를 덧붙이고 반론을 검토하세요.','모의고사':'시간이 부족했던 문항과 개념 오류를 구분하세요.','학습':'배운 내용을 한 문장으로 요약하세요.'}[log.kind];
  return [log.score===null?'점수 미입력':log.score+'점',log.score!==null&&log.score>=80?'잘한 풀이를 정리하세요.':focus,
    log.reflection?'다음 연습에서 확인할 내용 · '+log.reflection:''].filter(Boolean).join(' · ');
}
export function simulate(s:Scenario,logs:Log[],rules:Rule[],resources:{subject?:string}[]){
  const evidence=rules.filter(r=>r.track===s.track&&String(r.admission_year)===String(s.year)&&(!s.school||s.school===r.school)&&(!s.major||s.major===r.major));
  const points=analyze(logs).find(x=>x.subject===s.subject)?.points??[];
  const previous=points.at(-2),last=points.at(-1);
  const forecast=!previous||!last||last.minutes<=0?null:Math.round(Math.min(100,Math.max(0,
    last.score!+(last.score!-previous.score!)*Math.min(2,s.hours*60/last.minutes)))*10)/10;
  const work=s.track==='수시'?'교과 기록과 제출할 활동을 정리하세요.':'시험 과목과 응시 일정을 확인하세요.';
  return {...s,forecast,baseline_ids:points.map(l=>l.study_log_id),evidence,work,materials:resources.filter(r=>r.subject===s.subject).length,
    assumption:forecast===null?'같은 과목 점수 두 건과 최근 학습 시간이 필요해요.':'최근 두 점수 차이에 주당 계획 시간 / 최근 학습 시간(최대 2배)을 곱해 마지막 점수에 더한 단순 예상이에요.'};
}
export function recalculate(plan:Summary['plan'],logs:Log[]){
  const latest=plan&&analyze(logs).find(v=>v.subject===plan.subject)?.points.filter(v=>!plan.baseline_ids.includes(v.study_log_id)).at(-1);
  return {expected:plan?.forecast??null,actual:latest?.score??null,difference:latest&&plan?.forecast!=null?Number((latest.score!-plan.forecast).toFixed(2)):null};
}
