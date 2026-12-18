import 'server-only';
import type {DatabaseSync} from 'node:sqlite';
import {available,apply,type Mentor} from '@/lib/matching';
import {Failure,type Actor} from '@/lib/contracts';
import {account} from './local-account';
export function matchSchema(db:DatabaseSync){
 db.exec(`create table if not exists match_details(match_id text primary key references matches,lesson_type text,request text,title text);
 create table if not exists reviews(review_id text primary key,lesson_id text unique references lessons,mentor_id text references profiles,student_id text references profiles,rating integer check(rating between 1 and 5),comment text,reviewed_comment text);
 create index if not exists match_students on matches(student_id,status,starts_at);
 create index if not exists match_mentors on matches(mentor_id,status,starts_at);
 create table if not exists audit_logs(audit_id text primary key,actor_id text references profiles,action text,target_id text,reason_code text,result text,created_at text);`);
}
export function availableNow(db:DatabaseSync,m:Record<string,unknown>){
 const row=db.prepare('select lesson_type from match_details where match_id=?').get(String(m.match_id));
 if(!row)return !!db.prepare('select 1 from availability where mentor_id=? and starts_at<=? and ends_at>=?').get(String(m.mentor_id),String(m.starts_at),String(m.ends_at));
 const p=account(db,String(m.mentor_id)).profile;
 return !!p&&'major' in p&&available(p,apply.parse({mentor_id:m.mentor_id,subject:m.subject,lesson_type:row.lesson_type,starts_at:m.starts_at,ends_at:m.ends_at}));
}
export function meetingLocal(db:DatabaseSync,me:Actor,cmd:Record<string,unknown>,eligible:(m:Record<string,string>)=>boolean){
 const uid=me.user_id,admin=me.role==='admin',op=cmd.op,id=String(cmd.id??''),now=new Date().toISOString();
 if(op==='list')return db.prepare(`select m.*,l.lesson_id,d.request,d.lesson_type,d.title,
   (select created_at from history h where h.match_id=m.match_id and status='completed' limit 1) completed_at,
   exists(select from_review.review_id from reviews from_review where from_review.lesson_id=l.lesson_id) reviewed
   from matches m left join lessons l using(match_id) left join match_details d using(match_id)
   where ? or ? in(m.student_id,m.mentor_id) order by m.rowid desc`).all(Number(admin),uid).map(r=>({...r,lesson_type:r.lesson_type??'online',reviewed:!!r.reviewed}));
 if(op==='directory'||op==='pending'){
   if(op==='pending'&&!admin)throw new Failure('forbidden');
   return db.prepare(`select user_id from accounts where verification_status=? and profile is not null`).all(op==='directory'?'verified':'pending').flatMap(r=>{
     const mentor_id=String(r.user_id),a=account(db,mentor_id);
     if((op==='directory'&&db.prepare('select 1 from member_checks where user_id=? and limited=1').get(mentor_id))||a.role!=='mentor'||!a.profile||db.prepare('select 1 from blocks where blocker_id in (?,?) and blocked_id in (?,?)').get(uid,mentor_id,uid,mentor_id))return [];
     const stats=db.prepare('select avg(rating) rating,count(*) count from reviews where mentor_id=? and reviewed_comment is not null').get(mentor_id);
     return [{mentor_id,profile:a.profile,...stats}];
   });
 }
 if(op==='verify'&&admin){
   if(!db.prepare("select 1 from profiles where user_id=? and role='mentor'").get(id)||!account(db,id).profile)throw new Failure('invalid_state');
   if(!db.prepare("update accounts set verification_status=? where user_id=? and verification_status='pending' and profile is not null").run(String(cmd.decision),id).changes)throw new Failure('invalid_state');
   db.prepare("update profiles set verified=? where user_id=? and role='mentor'").run(Number(cmd.decision==='verified'),id);
   db.prepare('insert into audit_logs values(?,?,?,?,?,?,?)').run(crypto.randomUUID(),uid,'verify_mentor',id,'verification',String(cmd.decision),now);
   return {verification_status:cmd.decision};
 }
 if(op==='request'&&me.role==='student'){
   const input={...cmd};delete input.op;
   const a=apply.parse(input);
   if(!db.prepare("select 1 from profiles where user_id=? and role='mentor'").get(a.mentor_id))throw new Failure('not_found');
   const mentor=account(db,a.mentor_id);
   if(!eligible({student_id:uid,mentor_id:a.mentor_id})||!mentor.profile)throw new Failure('forbidden');
   if(!available(mentor.profile as Mentor,a))throw new Failure('invalid_state');
   const values=[uid,a.mentor_id,a.subject,a.starts_at,a.ends_at];
   if(db.prepare("select 1 from matches where student_id=? and mentor_id=? and subject=? and starts_at=? and ends_at=? and status in ('requested','accepted','approved')").get(...values))throw new Failure('duplicate');
   const mid=crypto.randomUUID();
   db.prepare("insert into matches values(?,?,?,?,?,?,'requested')").run(mid,...values);
   db.prepare('insert into match_details values(?,?,?,null)').run(mid,a.lesson_type,a.request??a.subject);
   db.prepare("insert into history values(?,?,null,'requested',?,?)").run(crypto.randomUUID(),mid,uid,now);
   db.prepare("insert into notifications values(?,?,'requested')").run(mid,a.mentor_id);
   return {match_id:mid,lesson_id:null,status:'requested'};
 }
 if(op==='reviews'){
   if(!db.prepare("select 1 from accounts where user_id=? and verification_status='verified'").get(id)||
    db.prepare('select 1 from member_checks where user_id=? and limited=1').get(id)||
    db.prepare('select 1 from blocks where (blocker_id=? and blocked_id=?) or (blocker_id=? and blocked_id=?)').get(uid,id,id,uid)||
    !account(db,id).profile)return [];
   return db.prepare("select rating,reviewed_comment comment from reviews join accounts on mentor_id=user_id where mentor_id=? and verification_status='verified' and reviewed_comment is not null").all(id);
 }
 if(op==='moderate'&&admin){
   if(!db.prepare('update reviews set reviewed_comment=? where review_id=?').run(String(cmd.comment),id).changes)throw new Failure('not_found');
   return {reviewed:true};
 }
 if(op==='moderation'&&admin)return db.prepare('select review_id,rating,comment from reviews where reviewed_comment is null').all();
 const m=db.prepare('select * from lessons join matches using(match_id) where lesson_id=?').get(id);
 if(!m||!eligible(m as Record<string,string>))throw new Failure('not_found');
 if(op==='open'&&uid===m.mentor_id&&m.status==='approved'){
   db.prepare("insert into match_details values(?,'online',?,?) on conflict(match_id) do update set title=excluded.title").run(m.match_id,m.subject,String(cmd.title));
   return {lesson_id:id,match_id:m.match_id,title:cmd.title};
 }
 if(op==='review'&&uid===m.student_id&&m.status==='completed'){
   if(db.prepare('select 1 from reviews where lesson_id=?').get(id))throw new Failure('duplicate');
   const review_id=crypto.randomUUID();
   db.prepare('insert into reviews values(?,?,?,?,?,?,null)').run(review_id,id,m.mentor_id,uid,Number(cmd.rating),String(cmd.comment));
   return {review_id};
 }
 throw new Failure('not_found');
}
