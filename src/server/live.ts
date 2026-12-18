import 'server-only';
import {client} from './live-auth';
import {portone} from './portone';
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
  return {
    me,
    async catalog(command){
      if(command.op==='references')return result(await db.rpc('funding_references',{cmd:command}));
      if(command.op==='candidates')return result(await db.rpc('ai_candidates',{school_grade:command.grade,area:command.region,offset_n:command.cursor,page_size:command.limit}));
      if(command.op==='cases')return result(await db.rpc('ai_cases'));
      return result(await db.rpc('support_action',{cmd:command}));
    },
    async rpc(name,args={}){return result(await db.rpc(name,args))},
    account:{
      async read(){return result(await db.rpc('my_account')) as Account},
      async save(profile){result(await db.rpc('save_member',{payload:profile}))},
      async change(op,purpose){result(await db.rpc('member_consent',{op,scope_name:purpose}))},
      async identify(input){return portone(settings,user.id,input)},
      async mentors(){return result(await db.rpc('mentor_directory')) as {mentor_id:string,profile:Profile}[]}
    },
    async record(id,goal){
      const table=db.from('student_records');
      const query=goal===undefined?table.select('record_id,goal,details'):table.update({goal}).select('record_id,goal,details');
      return result(await query.eq('record_id',id).eq('student_id',user.id).maybeSingle());
    },
    async shared(id,match){return result(await db.rpc('shared_goal',{rid:id,mid:match}))},
    async match(id){return result(await db.rpc('match_detail',{mid:id}))},
    async transition(id,action){return result(await db.rpc('transition_match',{mid:id,act:action}))}
  };
}
