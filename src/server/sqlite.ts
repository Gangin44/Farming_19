import 'server-only';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {Failure,uuid} from '@/lib/contracts';
import {classroomSchema} from './classroom-local';
import {socialSchema} from './social-local';
import {operatorSchema} from './operations-local';
import {matchSchema} from './matching-local';
import {learningSchema} from './learning-local';
import {bootstrap,schema,syncPublished} from './catalog/local.mjs';
import {usesPublished} from './catalog/published.mjs';

export const fixture=(n:number)=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export function transaction<T>(db:DatabaseSync,work:()=>T){
  db.exec('BEGIN IMMEDIATE');
  try{const data=work();db.exec('COMMIT');return data}
  catch(e){db.exec('ROLLBACK');throw e}
}
export function open(){
  if(process.env.APP_MODE!=='demo'||process.env.VERCEL)throw new Failure('forbidden');
  const test=process.env.EEON_TEST_DB||undefined;
  const rehearsal=process.env.EEON_REHEARSAL;
  if(rehearsal&&!/^[a-z0-9-]{1,32}$/.test(rehearsal))throw new Failure('forbidden');
  const dir=join(process.cwd(),test||rehearsal?'artifacts':'private');
  mkdirSync(dir,{recursive:true,mode:0o700});
  const published=usesPublished();
  const name=test?`test-${uuid.parse(test)}.sqlite`:rehearsal?`rehearsal-${rehearsal}.sqlite`:'demo.sqlite';
  const db=new DatabaseSync(join(dir,published&&!test?'public-'+name:name));
  try{
    db.exec('pragma busy_timeout=5000; pragma foreign_keys=on;');
    const version=()=>Number(db.prepare('pragma user_version').get()?.user_version);
    if(version()<10)transaction(db,()=>{
      if(version()<4){seed(db);if(published)schema(db);else bootstrap(db)}
      if(version()<5)learningSchema(db);
      if(version()<6)matchSchema(db);
      if(version()<7)classroomSchema(db);
      if(version()<8)socialSchema(db);
      if(version()<9)operatorSchema(db);
      if(version()<10)db.exec(`
        create table if not exists room_members(
          lesson_id text references lessons,user_id text references profiles,primary key(lesson_id,user_id));
        insert or ignore into activity_reports(activity_id,kind,created_at)
         select a.activity_id,'과외',m.ends_at from mentor_activities a
          join lessons l using(lesson_id) join matches m using(match_id)
          where m.status='completed' and not exists(select 1 from activity_reports r where r.activity_id=a.activity_id);
        pragma user_version=10;`);
    });
    if(published)syncPublished(db);
    return db;
  }catch(e){db.close();throw e}
}

function seed(db:DatabaseSync){
  db.exec(`
    create table if not exists profiles(user_id text primary key, account text unique, role text, verified integer, method text, consent integer);
    create table if not exists sessions(digest text primary key,user_id text references profiles,expires integer);
    create table if not exists student_records(record_id text primary key,student_id text references profiles,goal text,details text,share integer);
    create table if not exists availability(mentor_id text references profiles,starts_at text,ends_at text,primary key(mentor_id,starts_at));
    create table if not exists cases(case_id text primary key,title text);
    create table if not exists matches(match_id text primary key,student_id text references profiles,mentor_id text references profiles,
      subject text,starts_at text,ends_at text,status text,check(starts_at<ends_at));
    create table if not exists lessons(lesson_id text primary key,match_id text unique references matches);
    create table if not exists assignments(assignment_id text primary key,lesson_id text references lessons,title text);
    create table if not exists submissions(submission_id text primary key,assignment_id text references assignments);
    create table if not exists feedback(feedback_id text primary key,submission_id text unique references submissions,score integer);
    create table if not exists mentor_activities(activity_id text primary key,lesson_id text unique references lessons);
    create table if not exists history(event_id text primary key,match_id text references matches,previous text,status text,actor_id text references profiles,created_at text);
    create table if not exists notifications(match_id text references matches,user_id text references profiles,status text,primary key(match_id,user_id,status));
    create table if not exists accounts(user_id text primary key references profiles,email text unique,password_hash text,recovery_hash text unique,
      age_band text default 'unknown',age_checked_at text,age_recheck_at text,profile text,verification_status text);
    create table if not exists consents(consent_id text primary key,user_id text references profiles,purpose text,version text,created_at text,guardian_verified_at text,revoked_at text);
    create unique index if not exists active_purpose on consents(user_id,purpose) where revoked_at is null;
    create table if not exists identity_checks(check_id text primary key,user_id text references profiles,verification_method text,status text,verified_at text,expires_at text);
    create table if not exists blocks(blocker_id text references profiles,blocked_id text references profiles,lesson_id text references lessons,primary key(blocker_id,blocked_id));
    create table if not exists recommendations(request_id text not null,user_id text not null references profiles,kind text,items text,created_at text,primary key(user_id,request_id));
    create index if not exists by_consent on consents(user_id,created_at);
    create index if not exists by_event on history(match_id);
    create table if not exists recoveries(digest text primary key,user_id text references profiles,expires integer);
  `);
  ['A','B','M','N','O'].forEach((a,i)=>db.prepare('insert or ignore into profiles values(?,?,?,?,?,1)').run(
    fixture(i+1),a,['student','student','mentor','mentor','admin'][i],Number(a!=='N'),'demo_mock'));
  for(const i of [1,2])db.prepare('insert or ignore into student_records values(?,?,?,?,?)').run(fixture(10+i),fixture(i),`목표 ${i}`,`가상 성적 ${i}`,Number(i===1));
  for(let i=1;i<=5;i++){
    const uid=fixture(i);
    const mentor=i===3||i===4;
    const profile=mentor?{major:'교육학',subjects:'수학',experience:'학습 동아리',intro:'함께 풀어 봐요',style:'온라인',slots:[{day:'월',start:'16:00',end:'18:00'}]}:
      {grade:process.env.EEON_TEST_DB&&!usesPublished()?'고1':'중학교 2학년',region:process.env.EEON_TEST_DB&&!usesPublished()?'가상시 새봄구':'서울',interests:'과학 · 디자인',achievement:'기초',goal:'환경 디자이너',needs:''};
    const added=db.prepare(`insert or ignore into accounts(user_id,age_band,age_checked_at,age_recheck_at,profile,verification_status)
      values(?,'14plus','2026-01-01T00:00:00Z','2099-01-01T00:00:00Z',?,?)`).run(uid,i===5?null:JSON.stringify(profile),mentor?(i===3?'verified':'pending'):null);
    if(!added.changes)continue;
    for(const purpose of ['profile','lesson','share_goal'])db.prepare(`insert into consents values(?,?,?,'v1','2026-01-01T00:00:00Z',null,null)`).run(crypto.randomUUID(),uid,purpose);
    db.prepare(`insert into identity_checks values(?,?,'demo_mock','verified','2026-01-01T00:00:00Z','2099-01-01T00:00:00Z')`).run(crypto.randomUUID(),uid);
  }
  db.prepare('insert or ignore into availability values(?,?,?)').run(fixture(3),'2030-01-01T00:00:00Z','2030-01-03T00:00:00Z');
  for(const [i,student,hour] of [[21,1,15],[22,2,15],[23,1,10],[24,2,17]]){
    db.prepare('insert or ignore into matches values(?,?,?,?,?,?,?)').run(fixture(i),fixture(student),fixture(3),'수학',
      `2030-01-01T${hour}:00:00Z`,`2030-01-01T${hour+1}:00:00Z`,i===23?'completed':'requested');
  }
  db.prepare('insert or ignore into lessons values(?,?)').run(fixture(30),fixture(23));
  db.prepare('insert or ignore into assignments values(?,?,?)').run(fixture(31),fixture(30),'수학 복습');
  db.prepare('insert or ignore into submissions values(?,?)').run(fixture(32),fixture(31));
  db.prepare('insert or ignore into feedback values(?,?,90)').run(fixture(33),fixture(32));
  db.prepare('insert or ignore into mentor_activities values(?,?)').run(fixture(34),fixture(30));
}
