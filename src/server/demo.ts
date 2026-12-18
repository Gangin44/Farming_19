import 'server-only';
import {cookies} from 'next/headers';
import {randomBytes,createHash} from 'node:crypto';
import {actor,Failure,type Action,type accounts} from '@/lib/contracts';
import {open,transaction} from './sqlite';
import type {Store} from './store';
import {account,identify,save,updateConsent} from './local-account';
import {canJoin} from '@/lib/account';
import {classroomLocal} from './classroom-local';
import {socialLocal} from './social-local';
import {operatorLocal} from './operations-local';
import {meetingLocal,availableNow} from './matching-local';
import {learningLocal} from './learning-local';
import {localCatalog} from './catalog/demo';

export const cookie='eeon_demo';
export const digest=(value='')=>createHash('sha256').update(value).digest('hex');
export async function session(account:typeof accounts._output|{user_id:string}){
  const jar=await cookies();
  const token=randomBytes(32).toString('hex');
  const db=open();
  try{
    const me=actor.parse(typeof account==='string'?db.prepare('select user_id,role from profiles where account=?').get(account):db.prepare('select user_id,role from profiles where user_id=?').get(account.user_id));
    transaction(db,()=>{
      db.prepare('delete from sessions where digest=? or expires<=?').run(digest(jar.get(cookie)?.value),Date.now());
      db.prepare('insert into sessions values(?,?,?)').run(digest(token),me.user_id,Date.now()+28800000);
    });
    jar.set(cookie,token,{httpOnly:true,sameSite:'strict',path:'/',maxAge:28800});
    return me;
  }finally{db.close()}
}

export async function demo():Promise<Store>{
  const token=(await cookies()).get(cookie)?.value;
  if(!token||!/^[a-f0-9]{64}$/.test(token))throw new Failure('unauthenticated');
  const key=digest(token);
  const db=open();
  const row=db.prepare('select user_id,role from sessions join profiles using(user_id) where digest=? and expires>?').get(key,Date.now());
  if(!row){db.close();throw new Failure('unauthenticated')}
  const me=actor.parse(row);
  const uid=me.user_id;
  const admin=me.role==='admin';
  function lookup(id:string){
    const m=db.prepare(`select m.*,lesson_id from matches m left join lessons using(match_id)
      where match_id=? and (? or ? in(student_id,mentor_id))`).get(id,Number(admin),uid);
    if(!m)throw new Failure('not_found');
    return m;
  }
  function eligible(match:ReturnType<typeof lookup>,share=false){
    if(db.prepare('select 1 from member_checks where user_id in (?,?) and limited=1').get(match.student_id,match.mentor_id))return false;
    if(db.prepare('select 1 from blocks where blocker_id in (?,?) and blocked_id in (?,?)').get(match.student_id,match.mentor_id,match.student_id,match.mentor_id))return false;
    const s=account(db,String(match.student_id)),t=account(db,String(match.mentor_id));
    return s.role==='student'&&t.role==='mentor'&&(!share||s.allowed.includes('share_goal'))&&canJoin('demo',false,true,t.verification_status==='verified',false,{...s,invited:false},{...t,invited:false});
  }
  function change(id:string,op:Action){
    const m=lookup(id);
    const mentor=me.role==='mentor'&&uid===m.mentor_id;
    if((op==='approve'&&!admin)||(['accept','complete'].includes(op)&&!mentor)||(op==='reject'&&!mentor&&!admin))throw new Failure('forbidden');
    const from={accept:['requested'],approve:['accepted'],complete:['approved'],reject:[admin?'accepted':'requested'],cancel:['requested','accepted','approved']};
    if(!from[op].includes(String(m.status)))throw new Failure('invalid_state');
    const status={accept:'accepted',approve:'approved',complete:'completed',reject:'rejected',cancel:'cancelled'}[op];
    if(op==='approve'||op==='accept'){
      if(!eligible(m)||!availableNow(db,m))throw new Failure('invalid_state');
      if(db.prepare(`select 1 from matches where match_id<>? and status in ('accepted','approved') and
        (student_id=? or mentor_id=?) and starts_at<? and ends_at>?`).get(id,m.student_id,m.mentor_id,m.ends_at,m.starts_at))throw new Failure('time_conflict');
    }
    db.prepare('update matches set status=? where match_id=?').run(status,id);
    if(op==='approve')db.prepare('insert into lessons values(?,?)').run(crypto.randomUUID(),id);
    const time=process.env.EEON_TEST_DB?'2030-01-01T00:00:00.000Z':new Date().toISOString();
    db.prepare('insert into history values(?,?,?,?,?,?)').run(crypto.randomUUID(),id,m.status,status,uid,time);
    for(const user of [m.student_id,m.mentor_id])db.prepare('insert into notifications values(?,?,?)').run(id,user,status);
    return {match_id:id,status,lesson_id:lookup(id).lesson_id};
  }
  return {
    me,close:()=>db.close(),
    catalog:localCatalog(db,me),
    async rpc(name,args){
      if(name==='lesson_action'&&args)return transaction(db,()=>classroomLocal(db,me,args.cmd as Parameters<typeof classroomLocal>[2],eligible));
      if(name==='social_action'&&args)return transaction(db,()=>socialLocal(db,me,args.cmd as Parameters<typeof socialLocal>[2]));
      if(name==='operator_action'&&args)return transaction(db,()=>operatorLocal(db,me,args.cmd as Parameters<typeof operatorLocal>[2]));
      if(name==='meeting_action'&&args)return transaction(db,()=>meetingLocal(db,me,args.cmd as Record<string,unknown>,eligible));
      if(name==='learning_action'&&args)return transaction(db,()=>learningLocal(db,uid,args.cmd as Parameters<typeof learningLocal>[2]));
      if(name!=='save_recommendation'||me.role!=='student'||!args)throw new Failure('forbidden');
      return transaction(db,()=>{
        if(!account(db,uid).allowed.includes('profile'))throw new Failure('forbidden');
        db.prepare('insert into recommendations values(?,?,?,?,?) on conflict(user_id,request_id) do nothing')
          .run(String(args.rid),uid,String(args.task),JSON.stringify(args.items),new Date().toISOString());
        return true;
      });
    },
    account:{
      async read(){return account(db,uid)},
      async change(op,purpose){transaction(db,()=>updateConsent(db,uid,op,purpose))},
      async identify(input){return transaction(db,()=>{identify(db,uid,input);return account(db,uid)})},
      async save(profile){transaction(db,()=>{
        const current=account(db,uid);
        if(!current.allowed.includes('profile'))throw new Failure('forbidden');
        save(db,current,profile);
      })},
      async mentors(){
        const rows=meetingLocal(db,me,{op:'directory'},eligible) as {mentor_id:string;profile:import('@/lib/account').Profile}[];
        return rows.map(({mentor_id,profile})=>({mentor_id,profile}));
      }
    },
    async transition(id,op){return transaction(db,()=>change(id,op))},
    async record(id,goal){
      if(!account(db,uid).allowed.includes('profile'))throw new Failure('forbidden');
      const fields='record_id,goal,details';
      const result=goal===undefined?db.prepare(`select ${fields} from student_records where record_id=? and student_id=?`).get(id,uid):
        db.prepare(`update student_records set goal=? where record_id=? and student_id=? returning ${fields}`).get(goal,id,uid);
      if(!result)throw new Failure('not_found');
      return result;
    },
    async shared(id,mid){
      return transaction(db,()=>{
        const m=lookup(mid);
        if(uid!==m.mentor_id||m.status!=='approved'||!m.lesson_id||!eligible(m,true))throw new Failure('not_found');
        const result=db.prepare('select goal from student_records where record_id=? and student_id=? and share=1').get(id,m.student_id);
        if(!result)throw new Failure('not_found');
        return result;
      });
    },
    async match(id){
      return transaction(db,()=>{
        const m=lookup(id);
        const history=db.prepare('select previous,status,actor_id,created_at from history where match_id=? order by rowid').all(id);
        const work=!admin&&['approved','completed'].includes(String(m.status))&&eligible(m)?db.prepare(`select assignment_id,title,submission_id,feedback_id,score,activity_id
          from assignments left join submissions using(assignment_id) left join feedback using(submission_id)
          left join mentor_activities using(lesson_id) where lesson_id=?`).all(m.lesson_id):[];
        return {...m,history,work};
      });
    }
  };
}
