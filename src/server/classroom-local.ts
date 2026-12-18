import 'server-only';
import type {DatabaseSync} from 'node:sqlite';
import {Failure,type Actor} from '@/lib/contracts';
import {koreaDay} from '@/lib/support';
import {needsHelp} from '@/lib/classroom';
export function classroomSchema(db:DatabaseSync){
 db.exec(`create table if not exists messages(message_id text primary key,lesson_id text references lessons,user_id text references profiles,body text,created_at text,request_id text,unique(user_id,request_id));
 create index if not exists lesson_messages on messages(lesson_id);
 create table if not exists session_notes(note_id text primary key,lesson_id text references lessons,mentor_id text references profiles,body text,created_at text);
 create table if not exists flags(flag_id text primary key,reporter_id text,lesson_id text,post_id text,comment_id text,reason text,purpose text,assigned_to text,status text,created_at text,expires_at text);
 create table if not exists files(file_id text primary key,lesson_id text references lessons,user_id text,assignment_id text references assignments,mime text,bytes integer,content blob);
 create table if not exists due_dates(assignment_id text primary key references assignments,due_at text);
 create table if not exists answers(submission_id text primary key references submissions,body text);
 create unique index if not exists once_per_assignment on submissions(assignment_id);
 create table if not exists feedback_revisions(feedback_id text references feedback,revision integer,previous_score integer,score integer,evaluator_id text,body text,understanding text,created_at text,primary key(feedback_id,revision));
 create table if not exists journal(lesson_id text references lessons,study_log_id text references study_logs,primary key(lesson_id,study_log_id));
 create table if not exists exam_days(exam_id text primary key,student_id text,day text,title text);
 create table if not exists alerts(alert_id text primary key,user_id text,kind text,source_id text,created_at text);
 create index if not exists alerts_for_user on alerts(user_id,created_at);`);
}
export function alertUser(db:DatabaseSync,user:string,kind:string,source:string){
 db.prepare('insert into alerts values(?,?,?,?,?)').run(crypto.randomUUID(),user,kind,source,new Date().toISOString());
}
export function report(db:DatabaseSync,uid:string,reason:string,purpose:string,lesson:string|null,post:string|null=null,comment:string|null=null){
 const flag_id=crypto.randomUUID(),now=new Date();
 const admin=db.prepare("select user_id from profiles where role='admin' order by user_id limit 1").get();
 db.prepare("insert into flags values(?,?,?,?,?,?,?,?,'open',?,?)").run(flag_id,uid,lesson,post,comment,reason,purpose,admin?.user_id??null,now.toISOString(),new Date(+now+86400000).toISOString());
 if(admin)alertUser(db,String(admin.user_id),'flag',flag_id);
 return {flag_id,status:'open'};
}
type Cmd=Record<string,string>&{content:Uint8Array};
export function classroomLocal(db:DatabaseSync,me:Actor,c:Cmd,eligible:(m:Record<string,string>)=>boolean){
 const uid=me.user_id,{op,id,lid}=c,key=crypto.randomUUID(),now=new Date().toISOString();
 const all=(q:string,...args:string[])=>db.prepare(q).all(...args);
 const get=(q:string,...args:string[])=>db.prepare(q).get(...args);
 const mentor=me.role==='mentor',student=me.role==='student';
 if(op==='alerts')return [...all('select kind,source_id,created_at from alerts where user_id=? order by rowid desc',uid),...all('select status kind,match_id source_id from notifications where user_id=? order by rowid desc',uid)];
 if(op==='flags'&&me.role==='admin')return all(`select f.flag_id,f.lesson_id,f.post_id,f.comment_id,f.reason,f.purpose,f.status,f.created_at,d.resolution,d.restriction,d.center_id,
   coalesce(p.body,c.body) reported from flags f left join decisions d using(flag_id) left join posts p using(post_id)
   left join comments c on c.comment_id=f.comment_id where f.assigned_to=? order by f.rowid desc`,uid);
 if(op==='review'&&me.role==='admin'){
   const f=get("select * from flags where flag_id=? and assigned_to=? and purpose=? and status='open' and expires_at>? and lesson_id is not null",id,uid,c.reason_code,now);
   if(!f)throw new Failure('forbidden');
   db.prepare('insert into audit_logs values(?,?,?,?,?,?,?)').run(key,uid,'review_flag',id,c.reason_code,'allowed',now);
   return all("select body,created_at from messages where lesson_id=? and created_at between ? and ? order by rowid",String(f.lesson_id),new Date(Date.parse(String(f.created_at))-1800000).toISOString(),String(f.created_at));
 }
 if(op==='scores'&&student)return all(`select f.feedback_id,f.score,l.lesson_id,m.subject,r.body,r.understanding,r.revision,
    (select created_at from feedback_revisions where feedback_id=f.feedback_id and revision=1) created_at
    from feedback f join submissions s using(submission_id) join assignments a using(assignment_id) join lessons l using(lesson_id) join matches m using(match_id)
    join feedback_revisions r on r.feedback_id=f.feedback_id and r.revision=(select max(revision) from feedback_revisions where feedback_id=f.feedback_id)
    where m.student_id=? and m.status in ('approved','completed') order by f.rowid`,uid).map(r=>({...r,day:koreaDay(new Date(String(r.created_at)))}));
 if(op==='exam'&&student){
   db.prepare('insert into exam_days values(?,?,?,?)').run(key,uid,c.day,c.title);return {exam_id:key};
 }
 if(op==='exams'&&student)return all('select * from exam_days where student_id=? order by day',uid);
 const work=(lesson:string)=>all(`select a.assignment_id,a.lesson_id,a.title,m.subject,d.due_at,s.submission_id,b.body answer,f.feedback_id,f.score,r.revision,r.body,r.understanding
    from assignments a join lessons l using(lesson_id) join matches m using(match_id) left join due_dates d using(assignment_id)
    left join submissions s using(assignment_id) left join answers b using(submission_id) left join feedback f using(submission_id)
    left join feedback_revisions r on r.feedback_id=f.feedback_id and r.revision=(select max(revision) from feedback_revisions where feedback_id=f.feedback_id)
    where a.lesson_id=? order by a.rowid`,lesson).map(({feedback_id,score,revision,body,understanding,...w})=>({...w,grade:feedback_id?{feedback_id,score,revision:revision??1,body,understanding}:null}));
 if(op==='work')return all("select * from lessons join matches using(match_id) where ? in(student_id,mentor_id) and status in ('approved','completed')",uid)
   .flatMap(m=>eligible(m as Record<string,string>)?work(String(m.lesson_id)):[]);
 if(!lid)throw new Failure('not_found');
 const m=get("select * from lessons join matches using(match_id) where lesson_id=? and ? in(student_id,mentor_id) and status in ('approved','completed')",lid,uid);
 if(!m||!eligible(m as Record<string,string>))throw new Failure('not_found');
 const active=m.status==='approved',other=String(mentor?m.student_id:m.mentor_id);
 if(op==='block'){
   db.prepare('insert into blocks values(?,?,?)').run(uid,other,lid);return {blocked:true};
 }
 if(op==='flag')return report(db,uid,c.reason,c.purpose,lid);
 if(op==='presence'&&active){
   if(c.state==='enter'){
    db.prepare('insert or ignore into room_members values(?,?)').run(lid,uid);
    db.prepare('insert into room_presence values(?,?,null) on conflict(lesson_id) do update set ended=null').run(lid,now);
   }else if(db.prepare('delete from room_members where lesson_id=? and user_id=?').run(lid,uid).changes){
    db.prepare('update room_presence set ended=? where lesson_id=? and not exists(select 1 from room_members where lesson_id=?)').run(now,lid,lid);
   }
   return {state:c.state};
 }
 if(op==='token'&&active&&get('select lesson_type from match_details where match_id=?',String(m.match_id))?.lesson_type!=='offline')return {ready:true};
 const messages=()=>all('select message_id,user_id,body,created_at from messages where lesson_id=? order by rowid',lid).map(({user_id,...v})=>({...v,mine:user_id===uid}));
 if(op==='messages')return messages();
 if(op==='read')return {lesson_id:lid,subject:m.subject,status:m.status,lesson_type:get('select lesson_type from match_details where match_id=?',String(m.match_id))?.lesson_type??'online',
   notes:mentor?all('select body,created_at from session_notes where lesson_id=? order by rowid',lid):[],
   messages:messages(),files:all('select file_id,mime,bytes,assignment_id from files where lesson_id=? and content is not null',lid),
   journal:all(`select json_extract(data,'$.day') day,json_extract(data,'$.minutes') minutes,json_extract(data,'$.reflection') body from journal join study_logs using(study_log_id) where lesson_id=? and json_extract(data,'$.subject')=?`,lid,String(m.subject)),
   assignments:work(lid)};
 if(op==='send'&&active){
   const old=get('select * from messages where request_id=? and user_id=?',c.request_id,uid);
   if(old){if(old.lesson_id!==lid||old.body!==c.body)throw new Failure('duplicate');return {message_id:old.message_id,help:needsHelp(c.body)}}
   db.prepare('insert into messages values(?,?,?,?,?,?)').run(key,lid,uid,c.body,now,c.request_id);
   alertUser(db,other,'message',lid);
   const help=needsHelp(c.body);
   if(help)report(db,uid,'상담 중 도움 확인 요청','help',lid);
   return {message_id:key,help};
 }
 if(op==='share'&&student&&active&&get(`select 1 from study_logs where study_log_id=? and student_id=? and json_extract(data,'$.subject')=?`,id,uid,String(m.subject))){
   db.prepare('insert or ignore into journal values(?,?)').run(lid,id);return {shared:true};
 }
 if(op==='note'&&mentor){
   db.prepare('insert into session_notes values(?,?,?,?,?)').run(key,lid,uid,c.body,now);return {note_id:key};
 }
 const assignment=(aid:string)=>get('select 1 from assignments where assignment_id=? and lesson_id=?',aid,lid);
 if(op==='file'&&(c.assignment_id?assignment(c.assignment_id):active)){
   db.prepare('insert into files values(?,?,?,?,?,?,null)').run(key,lid,uid,c.assignment_id??null,c.mime,Number(c.bytes));
   return {file_id:key,mime:c.mime,bytes:c.bytes};
 }
 if(op==='upload'){
   const changed=db.prepare('update files set content=? where file_id=? and lesson_id=? and user_id=? and content is null and mime=? and bytes=? and (assignment_id is not null or ?)').run(c.content,id,lid,uid,c.mime,c.content.length,Number(active));
   if(changed.changes)return {file_id:id};
 }
 if(['link','download'].includes(op)){
   const row=get('select file_id,mime,bytes'+(op==='download'?',content':'')+' from files where file_id=? and lesson_id=? and content is not null',id,lid);
   if(row)return row;
 }
 if(op==='assign'&&mentor){
   db.prepare('insert into assignments values(?,?,?)').run(key,lid,c.title);
   db.prepare('insert into due_dates values(?,?)').run(key,c.due_at);alertUser(db,other,'assignment',lid);return {assignment_id:key};
 }
 if(op==='submit'&&student&&assignment(id)){
   if(get('select 1 from submissions where assignment_id=?',id))throw new Failure('duplicate');
   db.prepare('insert into submissions values(?,?)').run(key,id);
   db.prepare('insert into answers values(?,?)').run(key,c.body);
   alertUser(db,other,'submission',lid);return {submission_id:key};
 }
 if(op==='revisions'&&get('select 1 from feedback join submissions using(submission_id) join assignments using(assignment_id) where feedback_id=? and lesson_id=?',id,lid))
   return all('select * from feedback_revisions where feedback_id=? order by revision',id);
 if(op==='grade'&&mentor){
   const existing=get('select s.submission_id,f.feedback_id,f.score,(select max(revision) from feedback_revisions where feedback_id=f.feedback_id) revision from assignments a join submissions s using(assignment_id) left join feedback f using(submission_id) where lesson_id=? and '+(id?'f.feedback_id=?':'s.submission_id=?'),lid,id||c.submission_id);
   if(!existing)throw new Failure('not_found');
   const revision=Number(c.revision??0)+1;
   if((!id&&existing.feedback_id)||Number(existing.revision??(existing.feedback_id?1:0))!==revision-1)throw new Failure('invalid_state');
   if(id)db.prepare('update feedback set score=? where feedback_id=?').run(Number(c.score),id);
   else db.prepare('insert into feedback values(?,?,?)').run(key,existing.submission_id,Number(c.score));
   db.prepare('insert into feedback_revisions values(?,?,?,?,?,?,?,?)').run(id||key,revision,existing.score,Number(c.score),uid,c.body,c.understanding,now);
   alertUser(db,other,'feedback',lid);return {feedback_id:id||key,revision};
 }
 throw new Failure('not_found');
}
