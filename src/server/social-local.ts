import 'server-only';
import type {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {Failure,type Actor} from '@/lib/contracts';
import {defaultPrefs} from '@/lib/social';
import {alertUser,report} from './classroom-local';
import {account} from './local-account';
export function socialSchema(db:DatabaseSync){
 db.exec(`create table if not exists posts(post_id text primary key,user_id text references profiles,board text,title text,body text,hidden integer default 0,deleted integer default 0,created_at text);
 create table if not exists comments(comment_id text primary key,post_id text references posts,user_id text references profiles,body text,hidden integer default 0,created_at text);
 create table if not exists post_reactions(post_id text references posts,user_id text references profiles,primary key(post_id,user_id));
 create table if not exists resumes(resume_id text primary key,user_id text references profiles,title text,items text,created_at text);
 create table if not exists payment_history(payment_id text primary key,user_id text references profiles,amount integer,created_at text);
 create table if not exists settings(user_id text primary key references profiles,preferences text);
 create table if not exists tickets(ticket_id text primary key,user_id text references profiles,body text,answer text,assigned_to text,created_at text);
 create table if not exists activity_reports(activity_id text primary key references mentor_activities,kind text,certified_at text,certified_by text,created_at text);
 create table if not exists mentor_incentives(activity_id text primary key references mentor_activities,amount integer,updated_by text,created_at text);
 create table if not exists incentive_history(change_id text primary key,activity_id text references mentor_activities,previous_amount integer,amount integer,actor_id text,created_at text);
 create index if not exists board_posts on posts(board,hidden,deleted);
 create index if not exists replies on comments(post_id,hidden);
 insert into payment_history select lower(hex(randomblob(4)))||'-0000-4000-8000-000000000001',user_id,0,'2026-12-01T01:00:00Z' from profiles where account='A' and not exists(select 1 from payment_history h where h.user_id=profiles.user_id);`);
}
const alias=(id:unknown)=>'참여자 '+createHash('sha256').update(String(id)).digest('hex').slice(0,6);
export function socialLocal(db:DatabaseSync,me:Actor,c:Record<string,string>){
 const uid=me.user_id,admin=me.role==='admin',mentor=me.role==='mentor',now=new Date().toISOString(),{op,id}=c,k=crypto.randomUUID();
 const get=(q:string,...p:string[])=>db.prepare(q).get(...p);
 const all=(q:string,...p:string[])=>db.prepare(q).all(...p);
 const audit=(action:string,target:string,why:string)=>db.prepare('insert into audit_logs values(?,?,?,?,?,?,?)').run(crypto.randomUUID(),uid,action,target,why,'ok',now);
 const missing=():never=>{throw new Failure('not_found')};
 const visible='select * from posts where not hidden and not deleted';
 if(op==='posts'){
   return all(visible+" and (?='' or post_id=?) and (?='' or board=?) order by rowid desc",id??'',id??'',c.board??'',c.board??'').map(({user_id,...p})=>{
    const pid=String(p.post_id);
    const comments=all('select * from comments where post_id=? and not hidden order by rowid',pid).map(({user_id,...r})=>({...r,alias:alias(user_id),mine:uid===user_id}));
    const reactions=get('select count(*) n from post_reactions where post_id=?',pid)!.n;
    return {...p,alias:alias(user_id),mine:uid===user_id,comments,reactions,reacted:!!get('select 1 from post_reactions where post_id=? and user_id=?',pid,uid)};
   });
 }
 if(op==='create'){
   db.prepare('insert into posts values(?,?,?,?,?,0,0,?)').run(k,uid,c.board,c.title,c.body,now);return {post_id:k};
 }
 if(op==='flag'){
   if(c.post_id?!get(visible+' and post_id=?',c.post_id):!get('select 1 from comments c join posts p using(post_id) where not c.hidden and not p.hidden and not p.deleted and comment_id=?',c.comment_id))return missing();
   return report(db,uid,c.reason,'safety',null,c.post_id??null,c.comment_id??null);
 }
 if(op==='moderate'&&admin){
   const f=get('select * from flags where flag_id=? and assigned_to=?',id,uid);
   if(!f||f.lesson_id&&c.action!=='resolve')return missing();
   if(c.action!=='resolve')db.prepare(f.post_id?'update posts set hidden=? where post_id=? and not deleted':'update comments set hidden=? where comment_id=?').run(Number(c.action==='hide'),f.post_id??f.comment_id);
   db.prepare('update flags set status=? where flag_id=?').run(c.action,id);
   audit('moderate',id,c.action);return {status:c.action};
 }
 if(['edit','remove','react','undo','comment'].includes(op)){
   const p=get(visible+' and post_id=?',id);
   if(!p)return missing();
   if(op==='react'){
    if(db.prepare('insert or ignore into post_reactions values(?,?)').run(id,uid).changes&&p.user_id!==uid)alertUser(db,String(p.user_id),'reaction',id);
   }else if(op==='undo')db.prepare('delete from post_reactions where post_id=? and user_id=?').run(id,uid);
   else if(op==='comment'){
    db.prepare('insert into comments values(?,?,?,?,0,?)').run(k,id,uid,c.body,now);
    if(p.user_id!==uid)alertUser(db,String(p.user_id),'comment',id);
    return {comment_id:k};
   }else if(p.user_id!==uid)return missing();
   else if(op==='remove'){
    db.prepare("update posts set deleted=1,hidden=1,body='',title='' where post_id=?").run(id);
    db.prepare('delete from post_reactions where post_id=?').run(id);
   }else db.prepare('update posts set title=?,board=?,body=? where post_id=?').run(c.title,c.board,c.body,id);
   return {post_id:id};
 }
 if(op==='settings')return JSON.parse(String(get('select preferences from settings where user_id=?',uid)?.preferences??JSON.stringify(defaultPrefs)));
 if(op==='save'){
   const preferences={lessons:c.lessons,community:c.community,support:c.support};
   db.prepare('insert into settings values(?,?) on conflict(user_id) do update set preferences=excluded.preferences').run(uid,JSON.stringify(preferences));
   return preferences;
 }
 if(op==='payments')return all('select payment_id,amount,created_at from payment_history where user_id=? order by created_at desc',uid);
 if(op==='payment')return get('select payment_id,amount,created_at from payment_history where user_id=? and payment_id=?',uid,id)??missing();
 if(op==='tickets'||op==='assigned'&&admin)return all('select ticket_id,body,created_at,answer from tickets where '+(op==='assigned'?'assigned_to':'user_id')+'=? order by rowid desc',uid);
 if(op==='ticket')return get('select ticket_id,body,created_at,answer from tickets where user_id=? and ticket_id=?',uid,id)??missing();
 if(op==='ask'){
   const staff=get("select user_id from profiles where role='admin' order by user_id limit 1");
   db.prepare('insert into tickets values(?,?,?,null,?,?)').run(k,uid,c.body,staff?.user_id??null,now);
   return {ticket_id:k,status:'open'};
 }
 if(op==='answer'&&admin){
   const row=db.prepare('update tickets set answer=? where assigned_to=? and ticket_id=? and answer is null returning user_id').get(c.answer,uid,id);
   if(!row)throw new Failure('invalid_state');
   alertUser(db,String(row.user_id),'ticket',id);audit('answer',id,'support');return {ticket_id:id,status:'answered'};
 }
 if(me.role==='student'&&op==='compose'){
   db.prepare('insert into resumes values(?,?,?,?,?)').run(k,uid,c.title,JSON.stringify(c.items),now);return {resume_id:k};
 }
 if(op==='resumes')return all('select resume_id,title,created_at from resumes where user_id=? order by rowid desc',uid);
 if(op==='resume'){
   const r=get('select resume_id,title,created_at,items from resumes where user_id=? and resume_id=?',uid,id);
   return r?{...r,items:JSON.parse(String(r.items))}:missing();
 }
 if(op==='submit'&&mentor){
   const m=get("select * from lessons join matches using(match_id) where lesson_id=? and mentor_id=? and status='completed'",c.lesson_id,uid);
   if(!m||account(db,uid).verification_status!=='verified'||!account(db,uid).allowed.includes('lesson'))throw new Failure('invalid_state');
   if(get('select 1 from mentor_activities where lesson_id=?',c.lesson_id))throw new Failure('duplicate');
   db.prepare('insert into mentor_activities values(?,?)').run(k,c.lesson_id);
   db.prepare('insert into activity_reports values(?,?,null,null,?)').run(k,c.kind,now);return {activity_id:k};
 }
 const activities=`select a.activity_id,a.lesson_id,m.mentor_id,m.starts_at,m.ends_at,m.subject,coalesce(d.lesson_type,'online') lesson_type,r.kind,r.certified_at,i.amount
  from mentor_activities a join activity_reports r using(activity_id) join lessons l using(lesson_id) join matches m using(match_id)
  left join match_details d using(match_id) left join mentor_incentives i using(activity_id) where m.status='completed'`;
 if(op==='queue'&&admin||mentor&&['activities','certificate','incentives'].includes(op)){
   const rows=all(activities+' and (? or m.mentor_id=?) order by r.rowid desc',admin?'1':'0',uid).map(r=>({
    ...r,minutes:Math.floor((Date.parse(String(r.ends_at))-Date.parse(String(r.starts_at)))/60000),
    history:all('select previous_amount,amount,created_at from incentive_history where activity_id=? order by rowid',String(r.activity_id)) as {amount:number}[],
    activity_id:r.activity_id,certified_at:r.certified_at
   }));
   if(op==='certificate')return rows.find(r=>r.activity_id===id&&r.certified_at)??missing();
   return op==='incentives'?rows.filter(r=>r.certified_at&&r.history.length):rows;
 }
 if(admin&&['certify','pay'].includes(op)){
   const r=get(activities+' and a.activity_id=?',id);
   if(!r)return missing();
   if(op==='certify'){
    if(!r.certified_at){
     db.prepare('update activity_reports set certified_at=?,certified_by=? where activity_id=?').run(now,uid,id);
     audit('certify',id,'activity');alertUser(db,String(r.mentor_id),'certificate',id);
    }
    return {activity_id:id,certified_at:r.certified_at??now};
   }
   if(!r.certified_at)throw new Failure('invalid_state');
   const amount=Number(c.amount);
   if(r.amount!==amount){
    db.prepare('insert into mentor_incentives values(?,?,?,?) on conflict(activity_id) do update set amount=excluded.amount,updated_by=excluded.updated_by').run(id,amount,uid,now);
    db.prepare('insert into incentive_history values(?,?,?,?,?,?)').run(k,id,r.amount,amount,uid,now);
    audit('incentive',id,'activity');alertUser(db,String(r.mentor_id),'incentive',id);
   }
   return {activity_id:id,amount};
 }
 return missing();
}
