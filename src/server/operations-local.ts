import 'server-only';
import type {DatabaseSync} from 'node:sqlite';
import {Failure,type Actor} from '@/lib/contracts';
import {account} from './local-account';
import {usesPublished} from './catalog/published.mjs';

export function operatorSchema(db:DatabaseSync){
 db.exec(`create table if not exists member_checks(user_id text primary key references profiles,reviewed integer default 0,limited integer default 0);
 create table if not exists room_presence(lesson_id text primary key references lessons,started text,ended text);
 create table if not exists issue_history(id text primary key,report_id text,admin_id text,status text,resolution text,created_at text);
 create table if not exists decisions(flag_id text primary key references flags,admin_id text,resolution text,center_id text,restriction text,created_at text);
 create table if not exists policy_reports(policy_report_id text primary key,admin_id text,period text,items text,created_at text);
 create index if not exists first_request on history(match_id,status);
 create view if not exists engagement as select m.match_id,m.student_id,coalesce(nullif(trim(json_extract(a.profile,'$.region')),''),'미확인') region,
  date(coalesce((select min(created_at) from history h where h.match_id=m.match_id and h.status='requested'),m.starts_at),'+9 hours') day,
  m.status,exists(select h.match_id from history h where h.match_id=m.match_id and h.status='approved') or l.lesson_id is not null approved,
  case when r.certified_at is null then 0 else (unixepoch(m.ends_at)-unixepoch(m.starts_at))/60 end minutes
  from matches m join accounts a on a.user_id=m.student_id left join lessons l using(match_id)
   left join mentor_activities v using(lesson_id) left join activity_reports r using(activity_id);`);
}
export function operatorLocal(db:DatabaseSync,me:Actor,c:Record<string,string>){
 const {op,id}=c,uid=me.user_id,k=crypto.randomUUID(),now=new Date().toISOString();
 const get=(s:string,...p:string[])=>db.prepare(s).get(...p),all=(s:string,...p:string[])=>db.prepare(s).all(...p);
 const audit=(action:string,target:string,result:string,reason='management')=>db.prepare('insert into audit_logs values(?,?,?,?,?,?,?)').run(crypto.randomUUID(),uid,action,target,reason,result,now);
 const missing=():never=>{throw new Failure('not_found')};
 if(op==='visible')return all("select * from announcements where visible and audience in ('all',?) order by rowid desc",me.role).map(x=>({...x,visible:true}));
 if(me.role!=='admin')return missing();
 const limit=(user:string,value:number)=>db.prepare('insert into member_checks(user_id,limited) values(?,?) on conflict(user_id) do update set limited=excluded.limited').run(user,value);
 if(op==='dashboard')return get(`select count(*) requested,count(distinct student_id) users,coalesce(sum(approved),0) approved,
  count(*) filter(where status='approved') active,count(*) filter(where status='completed') completed,count(*) filter(where status='cancelled') cancelled,
  coalesce(sum(minutes),0) minutes from engagement where day between ? and ? and (?='' or region=?)`,c.start,c.end,c.region,c.region);
 if(op==='trend')return all(`select region,substr(day,1,7) period,count(distinct student_id) people,count(*) requests
  from engagement group by region,substr(day,1,7) having count(distinct student_id)>=10`);
 if(op==='snapshot'){
   db.prepare('insert into policy_reports values(?,?,?,?,?)').run(k,uid,c.period,JSON.stringify(c.items),now);
   audit('policy_save',k,'ok','aggregate');return {policy_report_id:k};
 }
 if(op==='download'){
   const r=get('select items from policy_reports where policy_report_id=? and admin_id=?',id,uid);
   if(!r)return missing();audit('policy_download',id,'ok','aggregate');return JSON.parse(String(r.items));
 }
 if(op==='members')return all("select p.user_id,p.role,c.limited,c.reviewed from profiles p left join member_checks c using(user_id) where p.role<>'admin' order by p.rowid desc").map(r=>{
   const a=account(db,String(r.user_id));
   return {...r,limited:!!r.limited,reviewed:!!r.reviewed,verified:!!a.method,verification_status:a.verification_status};
 });
 if(op==='member'){
   const r=get("select role from profiles where role<>'admin' and user_id=?",id);
   if(!r)return missing();
   if(c.action==='recheck'&&r.role==='mentor'){
     db.prepare("update accounts set verification_status='pending' where user_id=?").run(id);
     db.prepare('update profiles set verified=0 where user_id=?').run(id);
   }else if(c.action==='check')db.prepare('insert into member_checks(user_id,reviewed) values(?,1) on conflict(user_id) do update set reviewed=1').run(id);
   else if(['limit','release'].includes(c.action))limit(id,Number(c.action==='limit'));
   else throw new Failure('invalid_state');
   audit('member',id,c.action);return {action:c.action};
 }
 if(op==='staff')return all("select user_id from profiles where role='admin'");
 if(op==='assign'){
   if(!get("select 1 from profiles where user_id=? and role='admin'",c.staff))return missing();
   if(!db.prepare('update tickets set assigned_to=? where ticket_id=? and (assigned_to=? or assigned_to is null) and answer is null').run(c.staff,id,uid).changes)return missing();
   audit('ticket_assign',id,'ok','support');return {assigned:true};
 }
 if(op==='monitor')return all(`select l.lesson_id,m.subject,m.status,p.started,coalesce(p.ended,(select max(created_at) from history h where h.match_id=m.match_id and h.status in ('cancelled','completed'))) ended,
  (select count(*) from flags f where f.lesson_id=l.lesson_id and f.status='open') flags
  from lessons l join matches m using(match_id) left join room_presence p using(lesson_id) order by l.rowid desc`);
 if(op==='decision'){
   const row=get("select * from flags join lessons using(lesson_id) join matches using(match_id) where flag_id=? and assigned_to=? and flags.status='open'",id,uid);
   if(!row)return missing();
   if(c.restrict)limit(String(c.restrict==='mentor'?row.mentor_id:row.student_id),1);
   db.prepare('insert into decisions values(?,?,?,?,?,?)').run(id,uid,c.resolution,c.center_id??null,c.restrict??null,now);
   db.prepare("update flags set status='resolved' where flag_id=?").run(id);
   audit('review_decision',id,c.resolution,String(row.purpose));return {status:'resolved',lesson_id:row.lesson_id};
 }
 if(op==='audit_logs')return all('select * from audit_logs order by rowid desc limit 100');
 if(op==='imports')return {
  runs:all('select * from import_runs order by rowid desc').map(r=>({...r,summary:JSON.parse(String(r.summary))})),
  sources:all(`select dataset_id,provider,json_extract(snapshot,'$.source_mode') mode,max(collected_at) collected,count(*) records from sources ${usesPublished()?'join current_sources using(source_id)':''} group by dataset_id,provider,mode`)
 };
 if(op==='data_error_reports')return all(`select d.report_id,d.target_id,d.reason,d.status,coalesce(o.title,json_extract(s.snapshot,'$.title'),json_extract(s.snapshot,'$.school')) title,
   coalesce(json_extract(o.payload,'$.source_url'),json_extract(s.snapshot,'$.source_url')) url,(select resolution from issue_history h where h.report_id=d.report_id order by h.rowid desc limit 1) resolution
   from data_error_reports d left join opportunities o on o.opportunity_id=d.target_id left join sources s on s.source_id=d.target_id order by d.rowid desc`);
 if(op==='correction'){
   if(!db.prepare('update data_error_reports set status=? where report_id=?').run(c.status,id).changes)return missing();
   db.prepare('insert into issue_history values(?,?,?,?,?,?)').run(k,id,uid,c.status,c.resolution,now);
   audit('source_review',id,c.status,'correction');return {status:c.status};
 }
 if(op==='announcements')return all('select * from announcements order by rowid desc').map(r=>({...r,visible:!!r.visible}));
 if(op==='notice'){
   const result=id?db.prepare('update announcements set audience=?,body=?,visible=? where announcement_id=?').run(c.audience,c.body,Number(c.visible),id):
    db.prepare('insert into announcements values(?,?,?,?,?)').run(k,c.audience,c.body,Number(c.visible),now);
   if(!result.changes)return missing();
   audit('announcement',id||k,c.visible?'published':'hidden');return {announcement_id:id||k};
 }
 return missing();
}
