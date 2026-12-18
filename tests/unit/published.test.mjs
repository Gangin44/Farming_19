import {expect,it,vi,afterEach} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {schema,publish,ingest,examples} from '../../src/server/catalog/local.mjs';
import {normalize} from '../../src/server/catalog/normalize.mjs';
import {publicRows,checkPublished,mentionedMajors,usesPublished} from '../../src/server/catalog/published.mjs';
import {library} from '../../src/server/catalog/library';
import {localCandidates} from '../../src/server/ai/candidates';
vi.mock('server-only',()=>({}));
afterEach(()=>vi.unstubAllEnvs());
const options={terms:'공개 파일 시험',version:'1',collected:'2026-12-17',asOf:'2026-12-17'};
const fake=(id='test')=>normalize('opportunities','15116988',{external_id:id,source_mode:'file',provider:'시험기관',source_url:'https://www.data.go.kr/',
  title:'해외탐방장학금',category:'장학',benefit:'탐방 지원',eligibility:'일반고 · 기계공학과',starts_on:'2026-12-01',ends_on:'2026-12-18',
  metadata:{agency:'테스트재단',homepage:'https://example.org/?token=sample',audience:'일반고',grade:'1학년3학년'}},options);
function database(){
  const db=new DatabaseSync(':memory:');
  db.exec("create table profiles(user_id text primary key);insert into profiles values('A');create table cases(case_id text primary key,title text)");
  schema(db);return db;
}
it('03 공개 파일과 예시의 저장 경로 및 출처를 분리한다',()=>{
  vi.stubEnv('APP_MODE','demo');vi.stubEnv('EEON_TEST_DB','isolated');vi.stubEnv('EEON_CATALOG','examples');
  expect(usesPublished()).toBe(false);vi.stubEnv('EEON_CATALOG','public');expect(usesPublished()).toBe(true);
  vi.stubEnv('APP_MODE','live');expect(usesPublished()).toBe(false);
  expect(()=>checkPublished(examples('resources'))).toThrow('mode');
  const db=database();try{
    ingest(db,'resources',()=>examples('resources'));
    expect(()=>publish(db,publicRows([fake()]),'first')).toThrow('mode');
    expect(db.prepare('select count(*) n from sources').get().n).toBe(4);
  }finally{db.close()}
});
it('03 자료 검색은 기간 경계·활동 태그를 보존하고 미심사 항목을 신청 후보에서 제외한다',()=>{
  vi.stubEnv('APP_MODE','demo');vi.stubEnv('EEON_CATALOG','public');
  const db=database();try{
    const entries=publicRows([fake()]);publish(db,entries,'v1');publish(db,entries,'v1');
    const params={op:'public_list',grade:10,region:'서울',scope:'school',at:'2026-12-18T14:59:59.999Z',onlyCurrent:true,category:'대외활동'};
    const result=library(db,'A',params);
    expect(result).toMatchObject({total:1,verified:0,within_dates:1});
    const row=result.items[0];
    expect(row).toMatchObject({candidate:false,review:true,grade_min:'',grade_max:'',category:'장학',metadata:{homepage:'',fields:['기계공학과']}});
    expect(library(db,'A',{...params,at:'2026-12-18T15:00:00Z'}).total).toBe(0);
    expect(localCandidates(db,params).total).toBe(0);
    expect(library(db,'A',{...params,candidate:true}).total).toBe(0);
    expect(db.prepare('select count(*) n from opportunity_versions').get().n).toBe(1);
    const corrupt=structuredClone(entries);corrupt[0].row.title='변경';
    expect(()=>publish(db,corrupt,'v2')).toThrow('digest');
    expect(library(db,'A',params).items[0].title).toBe('해외탐방장학금');
    db.prepare("insert into bookmarks values('A',?)").run(row.opportunity_id);
    publish(db,publicRows([fake('next')]),'v3');
    expect(library(db,'A',params).total).toBe(1);
    expect(library(db,'A',{...params,saved:true}).items[0].archived).toBe(true);
  }finally{db.close()}
});
it('03 학과명은 명시된 용어만 추출해 특정 학교의 개설 학과로 단정하지 않는다',()=>{
  expect(mentionedMajors('특정학과 · 관련학과 / 공학계열특정학과 / 지역대학진학장학금관내특성화학과')).toEqual([]);
  expect(mentionedMajors('간호학과, 토목공학과 및 간호학과 학생')).toEqual(['간호학과','토목공학과']);
  const field=publicRows([fake()])[1].row;
  expect(field.metadata).toMatchObject({origin:'funding',count:1});expect(field.school).toBeUndefined();
});
it('03 팀 저장 API 응답을 오프라인으로 재생하고 ID가 다른 상세의 교체를 거부한다',()=>{
  mkdirSync('artifacts',{recursive:true});
  const cwd=mkdtempSync(resolve('artifacts','public-replay-'));
  const dir=resolve(cwd,'data/inbox');mkdirSync(dir,{recursive:true});
  const write=(name,data)=>writeFileSync(resolve(dir,name+'.json'),JSON.stringify(data));
  write('15158666',{...options,approved:true,svyYr:'2025',schlKrnNm:'학교'});
  write('15158666.responses',{pages:['<root><resultCode>00</resultCode><item><schlId>14</schlId><schlNm>학교</schlNm><korMjrNm>언어학과</korMjrNm><svyYr>2025</svyYr></item></root>']});
  write('MAJOR',{...options,url:'https://www.career.go.kr/',approved:true,gubun:'univ_list'});
  const sample=seq=>write('MAJOR.responses',{pages:[{dataSearch:{content:[{majorSeq:'01',mClass:'기계공학과',lClass:'공학'}]}}],details:{'01':{dataSearch:{content:[{majorSeq:seq}]}}}});
  const run=()=>spawnSync(process.execPath,[resolve('tools/prepare-public.mjs')],{cwd,encoding:'utf8',env:{APP_MODE:'demo',AI_MODE:'off'}});
  sample('01');const valid=run();expect(valid.status).toBe(0);expect(valid.stdout).toContain('"calls":0');
  const saved=()=>readFileSync(resolve(cwd,'artifacts/catalog-public.json'),'utf8');
  const old=saved();const titles=JSON.parse(old).map(e=>e.row.title);
  expect(titles.sort()).toEqual(['기계공학과','학교 언어학과'].sort());
  sample('02');expect(run().status).toBe(1);expect(saved()).toBe(old);
});
