import 'server-only';
import {z} from 'zod';
import {Failure} from '@/lib/contracts';
import {gradeNumber,statusFor,steps,type Notice,type Card} from '@/lib/support';
import type {Account} from '@/lib/account';
import type {Store} from '../store';
import type {Command} from '../catalog/service';
import {groups,rankCases,text,tokens,type AiCase,type Facts} from './ranking';
import {counselRank,dialogueInput,motive} from './counsel';
import {CHAT,tags,EMBED,dimensions,type Provider,type Selection} from './provider';


const term=z.string().trim().min(1).max(200);
const terms=z.array(term).max(10).optional();
const common={
  grade:z.number().int().min(1).max(12).nullable().optional(),
  region:z.string().trim().max(80).optional(),
  interests:terms,needs:terms,goals:terms,style:term.optional(),
  math_score:z.number().min(0).max(100).optional(),language_score:z.number().min(0).max(100).optional(),
  request_id:z.uuid().optional(),cursor:z.coerce.number().int().min(0).max(1000000).default(0),
  limit:z.number().int().min(1).max(30).default(12),
  synthetic:z.literal(false).optional(),preview:z.boolean().optional(),
};
export const aiRecommendationsInput=z.strictObject({...common,question:z.string().trim().max(500).optional()});
export const aiConsultationInput=z.strictObject({...common,topic:term,dialogue:dialogueInput.optional(),question:z.string().trim().min(1).max(500)});
export type AiRecommendationsInput=z.infer<typeof aiRecommendationsInput>;
export type AiConsultationInput=z.infer<typeof aiConsultationInput>;
export type RecommendationItem={id:string;title:string;kind:string;reason:string;source_ids:string[];score:number;
  region?:string;tuition?:string;year?:string;schoolType?:string;establishment?:string;fieldMention?:boolean;exampleId?:string;exampleTitle?:string;
  subject?:string;deadline?:string;benefit?:string;eligibility?:string;amount?:string;apply_url?:string};
type Evidence={source_id:string;title:string;provider:string;url:string;collected_on:string;version:string;as_of:string;mode:string;kind:string;subject:string;tuition:boolean};
type Page={items:(Notice&{source_id:string})[];next_cursor:string|null;total:number};
type Job='recommendations'|'consultations';
type Runtime={mode:'live'|'demo'|'public';readAccount:()=>Promise<Account>;fetchCatalog:(op:string,filters?:Partial<Command>)=>Promise<unknown>;
  rpc:NonNullable<Store['rpc']>;api?:Provider;now?:()=>Date};
function evidence(id:string,row:Facts,title:string,kind:string,mode:Runtime['mode']):Evidence|null{
  const url=text(row.source_url),provider=text(row.provider),collected_on=text(row.collected_on),
    version=text(row.version),as_of=text(row.source_updated_on)||collected_on;
  if(!id||!title||!provider||!version||!z.iso.date().safeParse(as_of).success||!z.iso.date().safeParse(collected_on).success)return null;
  if(mode==='demo'?row.source_mode!=='demo':!['api','file'].includes(text(row.source_mode)))return null;
  if(!URL.canParse(url))return null;
  const u=new URL(url);
  if(u.protocol!=='https:'||u.username||u.password||u.hostname.endsWith('.invalid')!==(mode==='demo'))return null;
  return {source_id:id,title,kind,subject:text(row.subject),provider,url,as_of,collected_on,version,mode:text(row.source_mode),tuition:row.dataset_id==='3071171'};
}
function relevance(input:string[],fields:string[]){
  const hay=fields.join(' ').toLowerCase();
  return [...new Set(input)].filter(t=>t&&hay.includes(t)).length;
}
// Local lookup synonyms are only search hints. All returned titles must exist in the selected catalog.
function studyTerms(raw:string){
  const related=[['프로그래밍','개발','코딩','소프트웨어','컴퓨터','웹','앱'],['그래픽','디자인','디자이너','미술','영상'],
    ['의료','보건','간호','의학'],['회계','경영','경제'],['반도체','전자','전기'],['토목','건축','건설'],
    ['물류','유통'],['로봇','기계','모빌리티'],['전통','역사','문화','유산','고고'],['국제','외교','정치']];
  return related.filter(group=>group.some(term=>raw.includes(term))).flat();
}
function normalizedCase(c:AiCase){
  return {...c,source_id:c.source_id||c.case_id,summary:c.summary};
}
const nextActions=['관련 분야를 살펴보세요.','관심 분야와 조건을 비교해 보세요.','직접 해 볼 활동을 골라 보세요.','필요한 과목과 준비물을 확인해 보세요.','해 본 활동과 목표를 다시 비교해 보세요.'];
export function makeAiService(runtime:Runtime){
  async function run(job:Job,input:AiRecommendationsInput|AiConsultationInput){
    const me=await runtime.readAccount();
    if(me.role!=='student'||!me.allowed.includes('profile')||!me.profile||!('grade' in me.profile))throw new Failure('forbidden');
    const p=me.profile;
    const grade=input.grade===undefined?gradeNumber(p.grade):input.grade,region=input.region??p.region;
    const request_id=input.request_id??crypto.randomUUID();
    const cursor=input.cursor??0,limit=input.limit??12;
    const now=runtime.now?.()??new Date();
    const goals=input.goals??[p.goal],interests=input.interests??[p.interests];
    const context='dialogue' in input?input.dialogue:undefined;
    const question=input.question??'',subject='topic' in input?input.topic:'';
    const intent=motive(question,context?.previous??(subject==='지원정보'?'학자금':undefined));
    const published=runtime.mode==='public';
    const focus=[...goals,...interests,input.style,question,subject].filter(Boolean).join(' ');
    const words=tokens(focus),follow=[...tokens(question),...tags(question)];
    // Score a dialogue follow-up separately. A request for 전공 must not boost 자유전공학부.
    const profileText=context?[...goals,...interests,input.style].filter(Boolean).join(' '):focus;
    const matchWords=context?tokens(profileText):words;
    const hints=runtime.mode!=='demo'?studyTerms(profileText):[];
    const filters={grade,region,cursor,limit,at:now.toISOString()};
    // Only SQL-selected notices enter the evidence set, before any vector search or model call.
    const page=await runtime.fetchCatalog('candidates',filters) as Page;
    // A separate read-only channel: never include unreviewed data in model input, vectors, plans or saves.
    const funding: {id:string;title:string;source:Evidence;fact:string;href:string;label:string;example?:string}[]=[];
    if(runtime.mode==='live'&&job==='consultations'&&intent==='학자금'){
      const scope=/대학|진학 후/.test(question)?'college':'school';
      const query=question.match(/[가-힣A-Za-z0-9]{2,}(?:장학금|장학회|재단)/)?.[0]??
        question.match(/대외활동|봉사|공모전|멘토링|진로체험|기숙사|생활비|등록금|대출/)?.[0]??'';
      const rows=await runtime.fetchCatalog('references',{scope,query:query.slice(0,100)}) as {items:Card[]};
      for(const r of rows.items){
        if(!r.referenceOnly||!r.review||r.candidate||r.source_mode!=='file'||!['15028252','15116988'].includes(r.dataset_id))continue;
        const source=evidence(r.opportunity_id,r,r.title,'미심사 참고 자료',runtime.mode);
        if(source)funding.push({id:r.opportunity_id,title:r.title,source,href:'/support/'+r.opportunity_id,label:'미심사 자료 보기',
          fact:[r.metadata?.agency,r.starts_on&&'자료상 모집 시작일 '+r.starts_on,'미심사 참고 자료 · 현재 모집 여부와 신청 자격은 운영기관 확인 필요'].filter(Boolean).join(' · ')});
        if(funding.length===3)break;
      }
    }
    const [rawCases,resources,admissions]=await Promise.all(['cases','resources','admission_rules'].map(k=>runtime.fetchCatalog(k)));
    const evidenceMap=new Map<string,Evidence>();
    function add(id:string,r:Facts,title:string,kind:string){
      const ref=evidence(id,r,title,kind,runtime.mode);
      if(ref)evidenceMap.set(id,ref);
      return !!ref;
    }
    const pool=(rawCases as AiCase[]).map(normalizedCase).filter(c=>{
      const r=c.summary;
      return !!text(r.career_group)&&!!evidence(c.source_id,r,text(r.goal)||text(r.career_group),'사례',runtime.mode);
    });
    const cases=rankCases(pool,{goals,interests:[...interests,...tags(question)],style:input.style,achievement:p.achievement,
      math_score:input.math_score,language_score:input.language_score},me.user_id);
    const careersByGroup=groups(cases);
    for(const c of cases){
      const raw=pool.find(row=>row.case_id===c.case_id)!;
      add(c.source_id,raw.summary,c.summary.goal||c.summary.career_group,'사례');
    }
    const opportunities:RecommendationItem[]=[];
    const needs=tokens(input.needs??p.needs);
    for(const r of page.items){
      if(!statusFor(r,grade,region,now).candidate||!add(r.source_id,r,r.title,r.category))continue;
      opportunities.push({id:r.opportunity_id,title:r.title,reason:r.eligibility,score:relevance([...words,...needs],[r.title,r.category,r.benefit]),
        kind:r.category,source_ids:[r.source_id],benefit:r.benefit,deadline:r.continuous?'상시':r.ends_on,eligibility:r.eligibility,apply_url:r.apply_url});
    }
    const materials:RecommendationItem[]=[];
    for(const r of [...resources as Facts[],...admissions as Facts[]]){
      const kind=text(r.kind)||'전형',title=text(r.title)||[r.school,r.major,r.track].filter(Boolean).join(' ');
      if(kind==='지역집계'||!title)continue;
      const source=text(r.source_id)||text(r.id);
      const fields=[title,kind,text(r.subject),text(r.description),text(r.criterion)];
      const meta=(r.metadata??{}) as Facts;
      const tuition=r.dataset_id==='3071171';
      const fieldMention=r.dataset_id==='funding-fields';
      const score=published?(3*relevance(matchWords.filter(t=>t.length>1),[title])+(context?0:relevance(follow,[title])*4)+
        (kind==='학과'?relevance(hints,[title]):0)):relevance(matchWords,fields)+(context?0:2*relevance(follow,fields))+
        (['학과','직업'].includes(kind)?relevance(hints,[title]):0);
      if(kind==='기관'&&r.region&&!text(r.region).split('|').some(a=>a==='전국'||a&&(region===a||region.startsWith(a+' '))))continue;
      if(!add(source,r,title,kind))continue;
      materials.push({id:text(r.id)||source,kind,title,score,source_ids:[source],subject:text(r.subject),
        region:text(r.region),tuition:tuition?text(r.value):undefined,year:tuition?text(r.period):undefined,
        schoolType:tuition?text(meta.school_type):undefined,establishment:tuition?text(meta.establishment):undefined,
        fieldMention,exampleId:fieldMention?text(meta.ref):undefined,exampleTitle:fieldMention?text(meta.example):undefined,
        reason:text(r.description)||text(r.criterion)||text(r.subject)||text(meta.work).slice(0,300)||kind,
        amount:r.dataset_id==='3071171'&&text(r.value)!==''?text(r.period)+'년 평균등록금 '+text(r.value)+'원':undefined});
    }
    const refs=[...evidenceMap.values()];
    const compared=new Set(cases.filter(c=>c.score>0).map(c=>c.source_id));
    const descriptions=new Map([...materials,...opportunities].map(m=>[m.source_ids[0],[m.reason,m.benefit,m.amount].filter(Boolean).join(' ')]));
    const forQuestion=(ref:Evidence)=>relevance(follow,[ref.title,ref.kind,ref.subject,descriptions.get(ref.source_id)??'']);
    const study=subject.includes('학습');
    const scoreById=new Map(materials.map(m=>[m.id,m.score]));
    const relevant=context?counselRank(refs.filter(r=>r.kind!=='사례'||compared.has(r.source_id)),question,context,scoreById,studyTerms(question.split(/말고|대신|아니라/).at(-1)??question),intent):refs.filter(r=>(!published||!scoreById.has(r.source_id)||(scoreById.get(r.source_id)??0)>0)&&(r.kind!=='사례'||compared.has(r.source_id))&&(!study||r.kind==='학습자료')&&(!question||forQuestion(r)>0));
    const questions:string[]=[];
    if(!grade)questions.push('학년을 확인해 주세요.');
    if(!region)questions.push('거주 지역을 확인해 주세요.');
    if(!opportunities.length)questions.push(published?'신청 조건까지 확인된 공고가 없어요. 공개 학자금 자료에서 기간과 자격을 확인해 보세요.':'조건에 맞는 접수 중 공고가 없어요. 학년과 지역을 바꿔 보세요.');
    if(opportunities.length)questions.push('지원 자격과 증빙은 신청 전 해당 기관에 확인해 주세요.');
    if(!relevant.length)questions.push(study?'담당 선생님에게 현재 단원과 보완할 과목을 확인해 보세요.':'관심 분야나 질문을 바꾸고 담당 기관에 조건을 확인해 보세요.');
    let selection:Selection|undefined,response_id:string|null=null;
    let status='off';
    let ranked=context?relevant:relevant.sort((a,b)=>forQuestion(b)-forQuestion(a)||relevance(words,[b.title,b.subject])-relevance(words,[a.title,a.subject]));
    if(published&&!context)ranked.sort((a,b)=>(scoreById.get(b.source_id)??0)-(scoreById.get(a.source_id)??0));
    if(runtime.mode==='live'&&intent==='학자금'&&job==='consultations'){
      const verified=new Set(opportunities.map(o=>o.source_ids[0]));
      ranked=ranked.filter(r=>verified.has(r.source_id));
    }
    const query=tags(context?[focus,intent,...ranked.slice(0,3).map(r=>r.title)].join(' '):focus);
    if(!published&&!input.preview&&runtime.api&&ranked.length&&query.length&&cursor===0){
      try{
        const args={allowed_ids:ranked.map(r=>r.source_id),model_name:EMBED,dims:dimensions,school_grade:grade,area:region};
        if(await runtime.rpc('ai_vector_ready',args)===true){
          const vector=await runtime.api.embed('query',request_id,query,args.allowed_ids);
          const hits=z.array(z.object({source_id:z.uuid(),body:z.string(),version:z.string()}))
            .parse(await runtime.rpc('ai_search',{...args,query_vector:JSON.stringify(vector.value)}));
          const matches=hits.flatMap(hit=>{
            const ref=ranked.find(r=>r.source_id===hit.source_id&&r.version===hit.version);
            return ref?[{...ref,subject:ref.subject+' '+tags(hit.body).join(' ')}]:[];
          });
          ranked=[...new Map([...matches,...ranked.filter(r=>!matches.some(m=>m.source_id===r.source_id))].map(r=>[r.source_id,r])).values()];
        }
        const result=await runtime.api.chat(job,request_id,focus,ranked,context?{
          intent,previous:context.previous,question,continuation:context.focus.length>0,
        }:undefined);
        selection=result.value;response_id=result.response_id;status='generated';
      }catch{status='unavailable';questions.push('AI 응답을 확인하지 못했어요. 원문 조건을 직접 확인해 주세요.')}
    }
    if(!ranked.length)status='insufficient';
    const preferred=selection?.source_ids??ranked.slice(0,steps.length).map(r=>r.source_id);
    const first=evidenceMap.get(preferred[0]);
    const plan=first?steps.map((title,i)=>{
      const source_id=selection?.plan[i].source_id??preferred[i%preferred.length];
      return {step:i+1,title,source_id,detail:`${evidenceMap.get(source_id)!.title} · ${nextActions[i]}`};
    }):[];
    const reason=selection?.reason??'입력한 조건';
    const answer=funding.length?'미심사 참고 자료입니다. 신청 자격과 현재 모집 여부는 운영기관에서 확인하세요.':published&&first&&materials.find(m=>m.id===first.source_id)?.fieldMention?
      `학자금 자료에서 관심 분야와 연결된 ‘${first.title}’을 찾았습니다. 개설 대학은 입학처에서 확인하세요.`:first?`${reason}${['관심 분야','목표'].includes(reason)?'를':'을'} 바탕으로 ‘${first.title}’부터 살펴보세요. ${selection?.feedback??'원문에서 조건을 확인하세요.'}`:
      '판단할 근거가 부족해요. 질문에 과목이나 관심 분야를 더해 주세요.';
    const groupItems=(kind:'직업'|'학과'):RecommendationItem[]=>careersByGroup.flatMap(g=>g.cases.map(c=>({
      id:c.case_id,title:kind==='직업'?c.summary.goal:c.summary.major,kind,reason:c.reason,source_ids:[c.source_id],score:c.score,
    }))).filter(c=>c.title);
    materials.sort((a,b)=>Number(preferred.includes(b.id))-Number(preferred.includes(a.id))||b.score-a.score||a.title.localeCompare(b.title,'ko'));
    const ofKind=(...k:string[])=>materials.filter(m=>k.includes(m.kind));
    const items=[
      ...cases.map((c,i)=>({case_id:c.case_id,source_id:c.source_id,slot:i+1,weight:c.score})),
      ...opportunities.map(o=>({opportunity_id:o.id,source_id:o.source_ids[0]})),
      ...materials.filter(m=>m.kind!=='전형'&&preferred.includes(m.id)).map(m=>({resource_id:m.id,source_id:m.source_ids[0]})),
    ];
    if(!input.preview)await runtime.rpc('save_recommendation',{rid:request_id,task:job,items,model_name:selection?CHAT:'rules'});
    return {published,funding,guidance:context?selection?.guidance:undefined,fallback:!selection,status,request_id,response_id,grade,region,questions,answer,plan,cases,groups:careersByGroup,
      careers:[...ofKind('직업'),...groupItems('직업')],majors:[...ofKind('학과'),...groupItems('학과')],
      content:ofKind('학습자료','기관'),universities:ofKind('대학'),qualifications:ofKind('자격'),roadmap:ofKind('전형'),
      opportunities,next_cursor:page.next_cursor,total:page.total,source_ids:[...evidenceMap.keys()],evidence:refs,
      selected_ids:preferred,subjects:[...new Set(materials.filter(m=>m.score>0).map(m=>m.subject).filter(Boolean))]};
  }
  return {
    recommend:(input:AiRecommendationsInput)=>run('recommendations',input),
    consult:(input:AiConsultationInput)=>run('consultations',input),
  };
}
export type RecommendationResult=Awaited<ReturnType<ReturnType<typeof makeAiService>['recommend']>>;
export type ConsultationResult=RecommendationResult;
