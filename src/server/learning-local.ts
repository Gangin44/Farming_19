import 'server-only';
import type {DatabaseSync} from 'node:sqlite';
import {Failure} from '@/lib/contracts';
import {account} from './local-account';
import type {Entry,Summary} from '@/lib/learning';
export function learningSchema(db:DatabaseSync){
  db.exec(`create table if not exists plans(plan_id text primary key,student_id text unique references profiles,data text);
    create table if not exists study_logs(study_log_id text primary key,student_id text references profiles,data text);
    create table if not exists learning_tasks(task_id text primary key,student_id text references profiles,data text,source text,generated integer,done integer default 0,unique(student_id,source));
    create table if not exists completed_support(task_id text primary key references tasks);
    create table if not exists announcements(announcement_id text primary key,audience text,body text,visible integer,created_at text);
    create index if not exists logs_student on study_logs(student_id);
    create index if not exists record_student on student_records(student_id);`);
  if(!db.prepare('select 1 from announcements').get())db.prepare("insert into announcements values(?,'all',?,1,?)").run(crypto.randomUUID(),'[예시] 학습 자료를 저장하면 로드맵에서 다시 열 수 있어요.',new Date().toISOString());
}
type Command={op:string;id?:string;data:Record<string,unknown>;tasks?:Entry[]};
export function learningLocal(db:DatabaseSync,uid:string,c:Command){
  const me=account(db,uid);
  if(me.role!=='student'||!me.allowed.includes('profile'))throw new Failure('forbidden');
  const {op,data,id}=c;
  const parse=(row?:Record<string,unknown>)=>row?JSON.parse(String(row.data)):null;
  if (op==='read'){
    const record=db.prepare("select record_id,details data from student_records where student_id=? and json_valid(details) order by rowid desc limit 1").get(uid);
    const plan=db.prepare('select plan_id,data from plans where student_id=?').get(uid);
    const logs=db.prepare('select * from study_logs where student_id=? order by rowid').all(uid).map(r=>({...parse(r),study_log_id:r.study_log_id}));
    const saved=db.prepare(`select t.*,o.title,exists(select 1 from completed_support d where d.task_id=t.task_id) done from tasks t join opportunities o on o.opportunity_id=t.source_opportunity_id where t.student_id=?`).all(uid);
    const tasks=db.prepare('select * from learning_tasks where student_id=? order by rowid').all(uid).map(r=>({...parse(r),task_id:r.task_id,done:!!r.done,generated:!!r.generated}));
    const calendar=db.prepare("select lesson_id,subject,starts_at,ends_at from matches join lessons using(match_id) where student_id=? and status='approved'").all(uid);
    const notifications=db.prepare('select status kind,match_id source_id from notifications where user_id=? order by rowid desc').all(uid);
    const announcements=db.prepare("select body,created_at from announcements where visible=1 and audience in ('student','all') order by created_at desc").all();
    return {record:record?{...parse(record),record_id:record.record_id}:null,plan:plan?{...parse(plan),plan_id:plan.plan_id}:null,logs,tasks:[...tasks,...saved.map(r=>({...r,done:!!r.done}))],calendar,announcements,notifications} as Summary;
  }
  const key=id??crypto.randomUUID(),json=JSON.stringify(data);
  if(op==='survey'){
    if(id){
      if(!db.prepare('update student_records set details=?,goal=? where student_id=? and record_id=?').run(json,String(data.goal),uid,id).changes)throw new Failure('not_found');
    }else db.prepare('insert into student_records values(?,?,?,?,0)').run(key,uid,String(data.goal),json);
    return {record_id:key};
  }
  if(op==='log'){
    if(id){
      if(!db.prepare('update study_logs set data=? where study_log_id=? and student_id=?').run(json,id,uid).changes)throw new Failure('not_found');
    }else db.prepare('insert into study_logs values(?,?,?)').run(key,uid,json);
    return {study_log_id:key};
  }
  if(op==='plan'){
    const row=db.prepare('insert into plans values(?,?,?) on conflict(student_id) do update set data=excluded.data returning plan_id').get(key,uid,json);
    if(id&&row?.plan_id!==id)throw new Failure('not_found');
    db.prepare('delete from learning_tasks where student_id=? and generated=1 and done=0').run(uid);
    for(const t of c.tasks??[]){
      const completed=db.prepare("select 1 from learning_tasks where student_id=? and done=1 and generated=1 and json_extract(data,'$.stage')=? and json_extract(data,'$.title')=?").get(uid,t.stage,t.title);
      if(!completed)db.prepare('insert into learning_tasks values(?,?,?,null,1,0)').run(crypto.randomUUID(),uid,JSON.stringify(t));
    }
    return row;
  }
  if(op==='task'){
    const src=data.source_resource_id?String(data.source_resource_id):null;
    if(src&&!db.prepare('select 1 from resources where resource_id=?').get(src))throw new Failure('not_found');
    return db.prepare(`insert into learning_tasks values(?,?,?,?,0,0) on conflict(student_id,source) do update set data=excluded.data returning task_id`).get(key,uid,json,src);
  }
  if(op==='edit'&&id){
    const original=db.prepare('select data from learning_tasks where task_id=? and student_id=?').get(id,uid);
    if(original){
      const {done,...changes}=data;
      db.prepare('update learning_tasks set data=?,done=coalesce(?,done) where task_id=?').run(JSON.stringify({...parse(original),...changes}),done===undefined?null:Number(done),id);
    }else{
      if(!db.prepare('select 1 from tasks where student_id=? and task_id=?').get(uid,id))throw new Failure('not_found');
      if(data.done===true)db.prepare('insert or ignore into completed_support values(?)').run(id);
      if(data.done===false)db.prepare('delete from completed_support where task_id=?').run(id);
      db.prepare('update tasks set day=coalesce(?,day),stage=coalesce(?,stage) where task_id=?').run(data.day?String(data.day):null,data.stage?Number(data.stage):null,id);
    }
    return {task_id:id};
  }
  throw new Failure('invalid_input');
}
