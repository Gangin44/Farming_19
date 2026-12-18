import 'server-only';
import {z} from 'zod';
import {accounts,action,edit,errors,Failure,uuid} from '@/lib/contracts';
import {config} from './config';
import {usesPublished} from './catalog/published.mjs';
import {live} from './live';
import type {Store} from './store';
import {accountAction} from './account-service';
import {liveAuth} from './live-auth';
import {route as catalog} from './catalog/service';
import {aiConsultationInput,aiRecommendationsInput,makeAiService} from './ai/index';
import {counselReply} from './ai/counsel';
import {operations} from './operations';
import {social} from './social';
import {classroom,closeRoom} from './classroom';
import {meetings} from './matching';
import {learningRoute,readLearning,recommendationInputs} from './learning';
import {liveProvider,adminAction} from './ai/live';

async function dispatch(req:Request,path:string[]){
  const [resource,id,verb]=path;
  const login=resource==='demo'&&id==='session'&&path.length===2&&req.method==='POST';
  if(login&&process.env.APP_MODE!=='demo')throw new Failure('not_found');
  const settings=config(req);
  let body:unknown={};
  if(req.method!=='GET'&&!(resource==='lessons'&&verb==='files'&&path[4]==='content'&&req.method==='PUT')){
    if(!(['bookmarks','posts'].includes(resource)&&['PUT','DELETE'].includes(req.method)&&!req.body)){
      if(req.headers.get('content-type')?.split(';')[0]!=='application/json')throw new Failure('invalid_input');
      try{ body=await req.json() }catch{throw new Failure('invalid_input')}
    }
  }
  let store:Store;
  const auth=resource==='auth'&&path.length===2&&req.method==='POST';
  if(auth&&['signup','login','logout','find_id','reset_password','change_password','update_password','oauth','enroll'].includes(id)){
    if(settings.mode==='demo')return (await import('./local-auth')).localAuth(id,body);
    return liveAuth(settings,id,body);
  }
  if(settings.mode==='demo'){
    const {session,demo}=await import('./demo');
    if(login)return session(z.strictObject({account:accounts}).parse(body).account);
    store=await demo();
  }else store=await live(settings);
  try{
    if(resource==='ai'&&path.length===2&&req.method==='POST'){
      if(settings.mode!=='live')throw new Failure('not_found');
      return await adminAction(store,settings,id,body);
    }
    if(resource==='announcements'||resource==='admin'&&(!['mentors','reviews','flags','tickets','mentor_activities'].includes(id)||id==='flags'&&path[3]==='decision'||id==='tickets'&&path[3]==='assign')){
      const result=await operations(store,req,path,body,settings.mode==='demo');
      if(id==='flags'&&path[3]==='decision'&&typeof body==='object'&&body&&'restrict' in body){
        const row=result as {lesson_id:string};
        return {...row,room_closed:await closeRoom(settings,row.lesson_id)};
      }
      return result;
    }
    if(resource==='mentors'||resource==='calendar'||resource==='matches'&&!id||resource==='lessons'&&(verb==='reviews'||!verb&&req.method==='PATCH')||resource==='admin'&&['mentors','reviews'].includes(id))return await meetings(store,req,path,body);
    if(['alerts','posts','resumes','payment_history','settings','tickets','help','mentor_activities'].includes(resource)||resource==='me'&&id==='incentives'||
       resource==='flags'&&typeof body==='object'&&body!==null&&!('lesson_id' in body)||resource==='admin'&&(['tickets','mentor_activities'].includes(id)||id==='flags'&&req.method==='PATCH'))
      return await social(store,req,path,body);
    if(['lessons','assignments','exams','blocks','flags','events'].includes(resource)||resource==='admin'&&id==='flags')return await classroom(store,settings,req,path,body);
    const learning=['home','reports','study_logs','simulations','plans'].includes(resource)||
      resource==='student_records'&&(!id||typeof body==='object'&&body!==null&&'style' in body)||
      resource==='tasks'&&(req.method==='PATCH'||req.method==='GET'&&new URL(req.url).searchParams.has('all')||req.method==='POST'&&typeof body==='object'&&body!==null&&!('source_opportunity_id' in body));
    if(learning||(resource==='recommendations'||resource==='consultations')&&req.method==='POST'&&path.length===1){
      if(store.me.role!=='student'||!store.rpc)throw new Failure('forbidden');
      const ai=makeAiService({
        mode:usesPublished()?'public':settings.mode,readAccount:()=>store.account.read(),rpc:store.rpc,
        api:settings.mode==='live'?liveProvider(store,settings):undefined,
        now:()=>settings.mode==='demo'&&process.env.EEON_TEST_DB&&!usesPublished()?new Date('2026-12-18T03:00:00Z'):new Date(),
        fetchCatalog:(op,options)=>store.catalog({op,...options}),
      });
      if(learning)return await learningRoute(store,req.method,path,body,ai.recommend);
      const profile=(await store.account.read()).profile;
      const defaults=recommendationInputs(await readLearning(store),profile&&'interests' in profile?profile.interests:undefined);
      if(resource==='recommendations')return await ai.recommend({...defaults,...aiRecommendationsInput.parse(body)});
      const input={...defaults,...aiConsultationInput.parse(body)};
      const result=await ai.consult(input);
      if(input.dialogue)return counselReply(result,input,profile&&'goal' in profile?profile.goal:'',result.guidance);
      return result;
    }
    if(resource==='demo'&&id==='reimport'&&path.length===2&&req.method==='POST'&&settings.mode==='demo'){
      if(store.me.role!=='admin')throw new Failure('forbidden');
      const {dataset}=z.strictObject({dataset:z.enum(['opportunities','resources','cases','admissions'])}).parse(body);
      return await store.catalog({op:'reimport',id:dataset});
    }
    if(['opportunities','resources','bookmarks','tasks','admission_rules','data_error_reports','notifications'].includes(resource))return await catalog(store,req,path,body);
    if(auth&&['verify_identity','verify_guardian','withdraw_consent'].includes(id))return await accountAction(store.account,id,body,new URL(req.url));
    const operation=new Map([['GET me','me'],['PATCH me','profile'],['PUT me/mentor_profile','mentor_profile'],['POST consents','consents']]).get(`${req.method} ${path.join('/')}`);
    if(operation)return await accountAction(store.account,operation,body,new URL(req.url));
    if(resource==='student_records'&&path.length===2){
      const params=new URL(req.url).searchParams;
      uuid.parse(id);
      if(req.method==='GET'&&params.size){
        if(params.size!==2||params.get('purpose')!=='lesson'||store.me.role!=='mentor')throw new Failure('not_found');
        return await store.shared(id,uuid.parse(params.get('match_id')));
      }
      if(store.me.role!=='student')throw new Failure('not_found');
      if(req.method==='GET')return await store.record(id);
      if(req.method==='PATCH')return await store.record(id,edit.parse(body).goal);
    }
    if(resource==='matches'&&id){
      uuid.parse(id);
      if(req.method==='GET'&&path.length===2)return await store.match(id);
      if(req.method==='POST'&&path.length===3){
        z.strictObject({}).parse(body);
        const op=action.parse(verb);
        if(op==='approve'&&store.me.role!=='admin')throw new Failure('forbidden');
        const result=await store.transition(id,op) as {lesson_id?:string};
        if((op==='cancel'||op==='complete')&&result.lesson_id)return {...result,room_closed:await closeRoom(settings,result.lesson_id)};
        return result;
      }
    }
    throw new Failure('not_found');
  }finally{store.close?.()}
}
export async function handle(req:Request,ctx:{params:Promise<{path:string[]}>}){
  const headers={'Cache-Control':'private, no-store','X-Request-ID':crypto.randomUUID()};
  try{
    const data=await dispatch(req,(await ctx.params).path);
    return data instanceof Response?data:Response.json({data},{headers});
  }catch(e){
    const {code,message}=e instanceof Failure?e:new Failure(e instanceof z.ZodError?'invalid_input':'unavailable');
    return Response.json({error:{code,message}},{headers,status:errors[code][0]});
  }
}