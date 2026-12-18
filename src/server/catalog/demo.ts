import 'server-only';
import type {DatabaseSync} from 'node:sqlite';
import type {Actor} from '@/lib/contracts';
import {Failure} from '@/lib/contracts';
import type {Catalog} from './service';
import {examples,ingest,syncPublished} from './local.mjs';
import {usesPublished} from './published.mjs';
import {library} from './library';
import {localCandidates} from '../ai/candidates';
import {datasets} from './normalize.mjs';

export function localCatalog(db:DatabaseSync,me:Actor):Catalog{
  const uid=me.user_id;
  return async cmd=>{
    const {op,id,query,category,day,stage,reason,target_type}=cmd;
    const published=usesPublished();
    if(published&&op==='public_list')return library(db,uid,cmd);
    if(published&&op==='reimport'){
      if(me.role!=='admin'||id!=='public')throw new Failure('forbidden');
      try{return syncPublished(db,true)}catch{throw new Failure('invalid_state','공개 파일 준비 상태를 확인해 주세요.')}
    }
    if(published&&op==='opportunities')throw new Failure('forbidden');
    if(op==='candidates')return localCandidates(db,cmd);
    if(op==='reimport'&&me.role==='admin'&&id&&datasets.includes(id))return ingest(db,id,()=>examples(id));
    if(op==='opportunities'){
      const select=db.prepare(`select o.payload,exists(select 1 from bookmarks b where b.user_id=? and b.opportunity_id=o.opportunity_id) saved
        from opportunities o where (?='' or opportunity_id=?) and (?='' or category=?) and
        instr(lower(title||' '||json_extract(payload,'$.provider')||' '||json_extract(payload,'$.benefit')),lower(?))>0 order by title,opportunity_id`);
      const refs=db.prepare('select snapshot from opportunity_sources join sources using(source_id) where canonical_id=?');
      return select.all(uid,id??'',id??'',category??'',category??'',query??'').map(r=>{
        const notice=JSON.parse(String(r.payload));
        return {...notice,saved:!!r.saved,sources:refs.all(notice.opportunity_id).map(x=>JSON.parse(String(x.snapshot)))};
      });
    }
    if(op==='cases')return db.prepare('select case_id,payload from case_details order by case_id').all().map(r=>({case_id:r.case_id,source_id:r.case_id,summary:JSON.parse(String(r.payload))}));
    if(op==='resources'||op==='admission_rules'){
      const sql=op==='resources'?'select resource_id id,metadata data from resources':'select admission_rule_id id,payload data from admission_rules';
      const active=published?' where '+(op==='resources'?'resource_id':'admission_rule_id')+' in (select source_id from current_sources)':'';
      return db.prepare(sql+active).all().map(r=>({...JSON.parse(String(r.data)),id:r.id,source_id:r.id}));
    }
    if(op==='tasks')return db.prepare(`select t.*,o.title from tasks t join opportunities o on o.opportunity_id=t.source_opportunity_id where student_id=? order by day,task_id`).all(uid);
    if(op==='notifications')return db.prepare(`select c.*,o.title from notice_changes c join opportunities o on o.opportunity_id=c.source_opportunity_id where user_id=? order by created_at desc`).all(uid);
    if(op==='data_error_reports'&&me.role==='admin')return db.prepare('select report_id,target_type,target_id,reason,status,created_at from data_error_reports order by created_at desc').all();
    if(!id||me.role!=='student')throw new Failure('forbidden');
    const target=target_type==='resource'?'resources where resource_id':target_type==='admission_rule'?'admission_rules where admission_rule_id':'opportunities where opportunity_id';
    if(!db.prepare(`select 1 from ${target}=?`).get(id))throw new Failure('not_found');
    if(op==='report'&&reason&&target_type){
      const report_id=crypto.randomUUID();
      db.prepare(`insert into data_error_reports values(?,?,?,?,?,'open',?)`).run(report_id,uid,target_type,id,reason,new Date().toISOString());
      return {report_id,status:'open'};
    }
    if(published&&['save','task'].includes(op)&&!db.prepare('select 1 from opportunities join current_sources using(source_id) where opportunity_id=?').get(id))throw new Failure('not_found');
    if(op==='task'&&day&&stage)return db.prepare(`insert into tasks values(?,?,?,?,?) on conflict(student_id,source_opportunity_id)
      do update set day=excluded.day,stage=excluded.stage returning task_id,source_opportunity_id,day,stage`).get(crypto.randomUUID(),uid,id,day,stage);
    if(op==='save')db.prepare('insert or ignore into bookmarks values(?,?)').run(uid,id);
    else if(op==='remove')db.prepare('delete from bookmarks where user_id=? and opportunity_id=?').run(uid,id);
    else throw new Failure('not_found');
    return {saved:op==='save'};
  };
}