import 'server-only';
import {client} from './live-auth';
import {portone} from './portone';
import {mockAge,requirePreview} from './preview';
import type {LiveSettings} from './config';
import type {Account,Profile} from '@/lib/account';
import {actor,Failure,errors} from '@/lib/contracts';
import type {Store} from './store';

function result({data,error}:{data:unknown,error:{code:string,message:string}|null}){
  if(error){
    if(error.code==='23P01') throw new Failure('time_conflict');
    if(error.code==='23505') throw new Failure('duplicate');
    if(error.code==='P0001' && Object.hasOwn(errors,error.message)) throw new Failure(error.message as keyof typeof errors);
    throw new Failure('unavailable');
  }
  if(data==null) throw new Failure('not_found');
  return data;
}
export async function live(settings:LiveSettings):Promise<Store>{
  const db=await client(settings);
  const {data:{user},error}=await db.auth.getUser();
  if(error||!user)throw new Failure('unauthenticated');
  let query=db.from('profiles').select('user_id,role').eq('user_id',user.id).eq('environment',settings.policy);
  if(settings.policy==='test_only')query=query.eq('test_allowed',true);
  const me=actor.parse(result(await query.maybeSingle()));
  // Only this server's PostgREST calls carry the additional Preview credential.
  // Never forward a browser header, or attach it to Auth, Realtime or Storage.
  function scoped<T extends {setHeader(name:string,value:string):T}>(call:T){
    return settings.previewMock?call.setHeader('x-eeon-preview-key',process.env.PREVIEW_MOCK_KEY!):call;
  }
  const rpc=(name:string,args?:Record<string,unknown>)=>scoped(args===undefined?db.rpc(name):db.rpc(name,args));
  if(settings.previewMock){
    await requirePreview(db);
    const ready=await rpc('preview_mock_ready');
    if(ready.error||ready.data!==true)throw new Failure('unavailable','Preview 모의 인증 SQL과 서버 키를 확인해 주세요.');
  }
  return {
    me,
    async catalog(command){
      if(command.op==='references')return result(await rpc('funding_references',{cmd:command}));
      if(command.op==='candidates')return result(await rpc('ai_candidates',{school_grade:command.grade,area:command.region,offset_n:command.cursor,page_size:command.limit}));
      if(command.op==='cases')return result(await rpc('ai_cases'));
      return result(await rpc('support_action',{cmd:command}));
    },
    async rpc(name,args={}){return result(await rpc(name,args))},
    account:{
      async read(){
        const account=result(await rpc('my_account')) as Account;
        return settings.previewMock?{...account,previewMock:true}:account;
      },
      async save(profile){result(await rpc('save_member',{payload:profile}))},
      async change(op,purpose){result(await rpc('member_consent',{op,scope_name:purpose}))},
      async identify(input){
        if(!settings.previewMock)return portone(settings,user.id,input);
        if(me.role==='admin')throw new Failure('forbidden');
        if(result(await rpc('preview_mock_identity',mockAge(input)))!==true)throw new Failure('unavailable');
        return {verified:true,method:'demo_mock'};
      },
      async mentors(){return result(await rpc('mentor_directory')) as {mentor_id:string,profile:Profile}[]}
    },
    async record(id,goal){
      const table=db.from('student_records');
      const query=goal===undefined?table.select('record_id,goal,details'):table.update({goal}).select('record_id,goal,details');
      return result(await scoped(query.eq('record_id',id).eq('student_id',user.id).maybeSingle()));
    },
    async shared(id,match){return result(await rpc('shared_goal',{rid:id,mid:match}))},
    async match(id){return result(await rpc('match_detail',{mid:id}))},
    async transition(id,action){return result(await rpc('transition_match',{mid:id,act:action}))}
  };
}
