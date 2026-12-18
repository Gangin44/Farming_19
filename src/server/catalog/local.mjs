import {readFileSync,statSync} from 'node:fs';
import {checkPublished} from './published.mjs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {datasets,ensure,standard,Invalid} from './normalize.mjs';

export function schema(db){
  db.exec(`
    create table if not exists publication(revision text primary key);
    create table if not exists current_sources(source_id text primary key);
    create table if not exists sources(source_id text primary key,provider text,dataset_id text,external_id text,digest text,snapshot text,collected_at text,unique(provider,dataset_id,external_id));
    create table if not exists import_runs(run_id text primary key,dataset_id text,status text,summary text,created_at text);
    create table if not exists opportunities(opportunity_id text primary key,source_id text references sources,title text,category text,payload text,revision integer);
    create table if not exists opportunity_sources(source_id text primary key references sources,canonical_id text references opportunities);
    create table if not exists opportunity_versions(source_id text references sources,revision integer,snapshot text,created_at text,primary key(source_id,revision));
    create table if not exists resources(resource_id text primary key references sources,kind text,metadata text);
    create table if not exists admission_rules(admission_rule_id text primary key references sources,payload text);
    create table if not exists case_details(case_id text primary key references cases,payload text);
    create table if not exists bookmarks(user_id text references profiles,opportunity_id text references opportunities,primary key(user_id,opportunity_id));
    create table if not exists tasks(task_id text primary key,student_id text references profiles,source_opportunity_id text references opportunities,day text,stage integer,unique(student_id,source_opportunity_id));
    create table if not exists notice_changes(user_id text references profiles,source_opportunity_id text references opportunities,revision integer,created_at text,primary key(user_id,source_opportunity_id,revision));
    create table if not exists data_error_reports(report_id text primary key,reporter_id text references profiles,target_type text,target_id text,reason text,status text,created_at text);
    create index if not exists opportunity_kind on opportunities(category,title);
    create index if not exists by_canonical on opportunity_sources(canonical_id);
  `);
}
function put(db,entry,summary,now,published){
  const {source_id:id,row:r,type,digest}=entry;
  ensure(published?['file','api'].includes(r.source_mode):r.source_mode==='demo','mode');
  const old=db.prepare('select digest from sources where source_id=?').get(id);
  const snapshot=JSON.stringify(r);
  db.prepare(`insert into sources values(?,?,?,?,?,?,?) on conflict(source_id) do update set digest=excluded.digest,snapshot=excluded.snapshot,collected_at=excluded.collected_at`).run(id,r.provider,r.dataset_id,r.external_id,digest,snapshot,now);
  if(old?.digest===digest){summary.duplicates++;return}
  if(old)summary.changed++;else summary.added++;
  if(type==='opportunities'){
    const previous=db.prepare('select canonical_id from opportunity_sources where source_id=?').get(id);
    const key=previous?.canonical_id??r.opportunity_id;
    ensure(key===r.opportunity_id,'mapping_conflict');
    const canonical=db.prepare('select * from opportunities where opportunity_id=?').get(key);
    if(!canonical)db.prepare('insert into opportunities values(?,?,?,?,?,1)').run(key,id,r.title,r.category,snapshot);
    else if(canonical.source_id===id){
      const prior=JSON.parse(canonical.payload);
      db.prepare('update opportunities set title=?,category=?,payload=?,revision=revision+1 where opportunity_id=?').run(r.title,r.category,snapshot,key);
      if(['starts_on','ends_on','continuous','eligibility','benefit','apply_url','grade_min','grade_max','region','title'].some(k=>prior[k]!==r[k])){
        db.prepare(`insert or ignore into notice_changes select user_id,opportunity_id,?,? from bookmarks where opportunity_id=?`).run(canonical.revision+1,now,key);
      }
    }else if(!previous)summary.merged++;
    db.prepare('insert or ignore into opportunity_sources values(?,?)').run(id,key);
    db.prepare('insert into opportunity_versions select ?,coalesce(max(revision),0)+1,?,? from opportunity_versions where source_id=?').run(id,snapshot,now,id);
  }else if(type==='resources')db.prepare('insert or replace into resources values(?,?,?)').run(id,r.kind,snapshot);
  else if(type==='admissions')db.prepare('insert or replace into admission_rules values(?,?)').run(id,snapshot);
  else{
    db.prepare('insert into cases values(?,?) on conflict(case_id) do update set title=excluded.title').run(id,r.goal);
    db.prepare('insert or replace into case_details values(?,?)').run(id,snapshot);
  }
}
export function ingest(db,dataset,load){
  return writeBatch(db,dataset,load,false);
}
function writeBatch(db,dataset,load,published){
  const now=new Date().toISOString();
  const summary={added:0,changed:0,duplicates:0,merged:0,errors:0};
  const record=(status,stats)=>db.prepare('insert into import_runs values(?,?,?,?,?)').run(randomUUID(),dataset,status,JSON.stringify(stats),now);
  db.exec('savepoint catalog_import');
  try{
    const batch=load();ensure(batch.length,'empty');
    for(const entry of batch)put(db,entry,summary,now,published);
    record('success',summary);db.exec('release catalog_import');return summary;
  }catch(e){
    db.exec('rollback to catalog_import;release catalog_import');
    const code=e instanceof Invalid?e.message:'format';record('failed',{errors:1,code});throw new Invalid(code);
  }
}
export function examples(type){
  ensure(datasets.includes(type));
  const raw=readFileSync(join(process.cwd(),'data','examples',type+'.csv'),'utf8');
  return standard(type,raw,{demo:true,collected:'2026-12-18',url:'https://example.invalid/cases'});
}
export function bootstrap(db){
  schema(db);
  for(const type of datasets){
    if(db.prepare(`select 1 from import_runs where dataset_id=?`).get(type))continue;
    try{ingest(db,type,()=>examples(type))}catch{/* Record once. Retry only on explicit reimport. */}
  }
}

export function publish(db,entries,revision){
  checkPublished(entries);
  const batches=new Map();
  for(const entry of entries){
    const code=entry.row.dataset_id;
    if(!batches.has(code))batches.set(code,[]);
    batches.get(code).push(entry);
  }
  db.exec('BEGIN IMMEDIATE');
  try{
    ensure(!db.prepare("select 1 from sources where json_extract(snapshot,'$.source_mode')='demo' limit 1").get(),'mode');
    if(!db.prepare('select revision from publication where revision=?').get(revision)){
      for(const [dataset,items] of batches)writeBatch(db,dataset,()=>items,true);
      // Old bookmarks and completed tasks keep their foreign keys. A withdrawn row never returns as a new result.
      db.exec('delete from current_sources;delete from publication;');
      const visible=db.prepare('insert into current_sources values(?)');
      for(const e of entries)visible.run(e.source_id);
      db.prepare('insert into publication values(?)').run(revision);
    }
    db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e}
  return {sources:entries.length};
}
export function syncPublished(db,force=false){
  const file=join(process.cwd(),'artifacts','catalog-public.json');
  const meta=statSync(file,{throwIfNoEntry:false});
  if(!meta){if(force)throw new Invalid('missing_input');return}
  const revision=meta.mtimeMs+'/'+meta.size;
  if(!force&&db.prepare('select 1 from publication where revision=?').get(revision))return;
  try{
    return publish(db,JSON.parse(readFileSync(file,'utf8')),revision);
  }catch(e){
    if(force||!db.prepare('select 1 from publication').get())throw e;
    // A malformed replacement must not take away the previously validated catalog.
    const failure=JSON.stringify({revision,errors:1});
    db.prepare("insert into import_runs select ?,'public','failed',?,? where not exists(select 1 from import_runs where dataset_id='public' and summary=?)")
      .run(randomUUID(),failure,new Date().toISOString(),failure);
  }
}
