import {DatabaseSync} from 'node:sqlite';
import {expect,it} from 'vitest';
import {schema,examples,ingest} from '../../src/server/catalog/local.mjs';
import {normalize,csv,standard} from '../../src/server/catalog/normalize.mjs';
import {address,xml} from '../../tools/providers/transport.mjs';
import {collect} from '../../tools/providers/index.mjs';
import {fromFile} from '../../tools/providers/files.mjs';
import {statusFor,categories} from '../../src/lib/support';

function database(){
  const db=new DatabaseSync(':memory:');
  db.exec("create table profiles(user_id text primary key);insert into profiles values('A'),('B');create table cases(case_id text primary key,title text)");schema(db);return db;
}
it('4개 CSV 반복 적재와 한국 마감 경계',()=>{
  const db=database();
  for(const [type,n] of Object.entries({opportunities:6,cases:9,resources:4,admissions:2})){
    expect(ingest(db,type,()=>examples(type)).added).toBe(n);
    expect(ingest(db,type,()=>examples(type)).duplicates).toBe(n);
  }
  const rows=examples('opportunities').map(e=>e.row);
  const status=(row,time)=>statusFor(row,10,'가상시 새봄구',new Date(time));
  expect(rows.map(r=>status(r,'2026-12-18T03:00Z').status)).toEqual(['접수 중','오늘 마감','마감','학년 불일치','추가 확인','접수 예정']);
  expect(status(rows[1],'2026-12-18T14:59:59.999Z').candidate).toBe(true);
  expect(status(rows[1],'2026-12-18T15:00Z').candidate).toBe(false);
  expect(status({...rows[1],ends_on:'2026-12-18T16:00:00+09:00'},'2026-12-18T07:00:01Z').candidate).toBe(false);
  for(const category of categories)expect(normalize('opportunities','sample',{...rows[0],category},{demo:true}).row.category).toBe(category);
  db.close();
});
it('두 원천 한 회차·새 회차·마감 변경 이력과 찜한 학생 알림·실패 롤백',()=>{
  const db=database();const first=examples('opportunities')[0].row;
  const entry=(provider,round,ends_on=first.ends_on,source_updated_on=first.source_updated_on)=>{
    const external_id='DEMO-'+round;
    return normalize('opportunities','sample',{...first,external_id,provider,ends_on,source_updated_on},{demo:true,mapping:{[external_id]:{program:'시험',round}}});
  };
  const one=entry('기관1','봄'),two=entry('기관2','봄');
  const load=(...items)=>ingest(db,'sample',()=>items);
  const count=table=>db.prepare(`select count(*) n from ${table}`).get().n;
  expect(load(one,two).merged).toBe(1);expect(count('opportunities')).toBe(1);expect(count('opportunity_sources')).toBe(2);
  load(entry('기관1','여름'));expect(count('opportunities')).toBe(2);
  db.prepare('insert into bookmarks values(?,?)').run('A',one.row.opportunity_id);
  const changed=entry('기관1','봄','2027-01-12','2026-12-19');
  const before=db.prepare('select * from sources where source_id=?').get(one.source_id);
  expect(()=>load(changed,{...two,row:{...two.row,source_mode:'file'}})).toThrow();
  expect(db.prepare('select * from sources where source_id=?').get(one.source_id)).toEqual(before);
  expect(db.prepare(`select status from import_runs order by rowid desc`).get().status).toBe('failed');
  expect(count('notice_changes')).toBe(0);expect(load(changed).changed).toBe(1);load(changed);
  expect(count('opportunity_versions')).toBe(4);expect(db.prepare('select user_id from notice_changes').all()).toEqual([{user_id:'A'}]);
  const date=id=>JSON.parse(db.prepare('select snapshot from sources where source_id=?').get(id).snapshot).source_updated_on;
  expect(date(one.source_id)).toBe('2026-12-19');expect(date(two.source_id)).toBe(first.source_updated_on);db.close();
});
it('CSV 인용·BOM, XML 엔티티·CDATA·인증 오류, 키 1회 인코딩',()=>{
  expect(csv('\ufeffid,name\r\n001,"A, B\n""C"""')[0]).toEqual({id:'001',name:'A, B\n"C"'});
  expect(()=>csv('id,id\na,b')).toThrow();expect(()=>csv('id\n"broken')).toThrow();
  expect(xml('<body><resultCode>00</resultCode><item><id>0001</id><name><![CDATA[가]]>&amp;나</name></item></body>','id').rows[0]).toEqual({id:'0001',name:'가&나'});
  expect(()=>xml('<r><returnReasonCode>30</returnReasonCode></r>','id')).toThrow('authentication');
  expect(()=>xml('<!DOCTYPE a><a/>','id')).toThrow();
  const env={DATA_GO_KR_SERVICE_KEY:'synthetic+/='};
  expect(address('https://apis.data.go.kr/test',{},env).searchParams.get('serviceKey')).toBe(env.DATA_GO_KR_SERVICE_KEY);
  expect(()=>address('https://api.odcloud.kr/test',{},{DATA_GO_KR_SERVICE_KEY:'x%2B'})).toThrow();
  expect(address('https://api.socialservice.or.kr:444/test',{},env).search).toBe('');
  expect(()=>address('http://www.career.go.kr',{},env)).toThrow();
});
const meta={asOf:'2026-12-01',collected:'2026-12-18',terms:'시험',version:'v1',url:'https://www.data.go.kr/'};
it('평균등록금은 소수·0원·올바른 구분자를 보존하고 오류 레코드를 구별한다',()=>{
  const input=['대학명,지역별,평균등록금(원)','가,강원,4231664.8','나,서울,0','다,인천,"1,000.50"','라,서울,','마,서울,"1,2"','바,서울,-','사,서울,1e4',',서울,10','아,,11'].join('\n');
  const rejected=[];
  const rows=fromFile('3071171',input,{...meta,year:'2026'},e=>rejected.push(e));
  expect(rows.map(e=>e.row.value)).toEqual(['4231664.8','0','1000.50']);
  expect(rows[2].row.metadata).toMatchObject({original_amount:'1,000.50',period:'2026',unit:'원'});
  expect(rejected.map(e=>[e.record,e.reason])).toEqual([[4,'tuition_missing'],[5,'tuition_format'],[6,'tuition_format'],[7,'tuition_format'],[8,'school_missing'],[9,'region_missing']]);
  expect(()=>fromFile('3071171',input,{...meta,year:'2026'})).toThrow('tuition_missing');
});
it('정부24 ID 조인과 미확인 격리, 학교 필수 인자',async()=>{
  const get=async(_,p)=>({data:[{서비스명:'시험',서비스ID:p['cond[서비스ID::EQ]']??'001'}]});
  const [entry]=await collect('15113968',get,meta,true);expect(entry.row.review).toBe(true);expect(entry.row.external_id).toBe('001');
  await expect(collect('15113968',async(_,p)=>({data:[{서비스명:'시험',서비스ID:p['cond[서비스ID::EQ]']?'B':'A'}]}),meta,true)).rejects.toThrow('join');
  for(const id of ['15158665','15158666','15158955','15158684','MAJOR'])await expect(collect(id,get,meta,true)).rejects.toThrow();
});
it('공개 표준 집계 단위와 등록금 변환, 미검증 입시 차단',()=>{
  const header='source_mode,provider,external_id,kind,title,region,subject,description,period,value,unit,source_url,collected_on';
  for(const unit of ['가구','명','개소','건'])expect(standard('resources',header+`\nfile,시험,001,지역집계,공개지표,서울,,,2026-11,0,${unit},https://www.data.go.kr/,2026-12-18`,meta)[0].row.metadata.unit).toBe(unit);
  expect(fromFile('3071171','대학명,지역별,평균등록금(원)\n시험,서울,"1,000"',{...meta,year:'2026'})[0].row.value).toBe('1000');
  expect(()=>normalize('admissions','admissions',{provider:'시험',source_mode:'file',external_id:'1',school:'시험',major:'학과',track:'수시',admission_year:'2027',criterion:'자료'},meta)).toThrow('admissions_review');
});
it('4개 대학 XML, 학교 코드와 동명 학과 분리',async()=>{
  for(const id of ['15158665','15158666','15158955','15158684']){
    const run=name=>collect(id,async(_,p,marker)=>{
      expect(p.svyYr).toBe('2025');expect(p.schlKrnNm??p.schlId).toBe(['15158665','15158666'].includes(id)?name:'00001');
      return xml(`<root><resultCode>00</resultCode><item><schlId>00001</schlId><svyYr>2025</svyYr><schlNm>${name}</schlNm><korMjrNm>국어</korMjrNm><kediMjrId>${name}-1</kediMjrId><schlMjrId>${name}-1</schlMjrId></item></root>`,marker);
    },{...meta,svyYr:'2025',schlId:'00001',schlKrnNm:name},true);
    const [r]=await run('기관1');expect(r.row.metadata.schlId).toBe('00001');
    expect((await run('기관2'))[0].source_id).not.toBe(r.source_id);
  }
});
it('상담·기관과 중앙·지역 복지 구분 및 직업·학과 상세 결합',async()=>{
  for(const id of ['15090532','15108347']){
    const [entry]=await collect(id,async(_,p)=>({rows:[{servId:'01',servNm:'교육 상담',enfcEndYmd:'20261231',alwServCn:p.servId?'상담 지원':''}]}),meta,true);
    expect(entry.row).toMatchObject({benefit:'상담 지원',ends_on:'',source_mode:'api',review:true});
  }
  for(const id of ['15109781','15057683']){
    const [entry]=await collect(id,async()=>({rows:[{cnterNm:'센터',ctpvNm:'서울',roadNmAddr:'주소',rprsTelno:'시험 연락처',providerId:'0001',providerName:'시설',address:'서울'}]}),meta,true);
    expect(entry.row.kind).toBe('기관');
  }
  const [job]=await collect('jobs',async(_,p)=>p.seq?{baseInfo:{job_cd:p.seq},certiList:['표본'],departList:['학과']}:{jobs:[{job_cd:'003',job_nm:'직업'}]},meta,true);
  expect(job.row.metadata.certifications).toEqual(['표본']);
  const [major]=await collect('MAJOR',async(_,p)=>({dataSearch:{content:[{majorSeq:'0002',mClass:'학과',lClass:p.gubun}]}}),{...meta,gubun:'univ_list'},true);
  expect(major.row.metadata.gubun).toBe('univ_list');
});
it('고교·대학 장학재단 열 차이, 연장 전후 ID, 홈페이지와 신청처 분리',()=>{
  for(const id of ['15116988','15028252']){
    const high=id==='15116988';
    const raw=`운영기관명,상품명,모집시작일,모집종료일,소득기준 상세내용,성적기준 상세내용,지원내역 상세내용,${high?'학교구분,홈페이지주소':'대학구분,학과구분,홈페이지 주소'}\n기관,학자금 대출,20261201,20261231,기준,조건,지원,${high?'고교':'대학원,국어'},https://www.data.go.kr/`;
    const [record]=fromFile(id,raw,meta);
    expect(record.row.apply_url).toBe('');expect(record.row.metadata.product).toBe('대출');
    expect(record.row.metadata.graduate).toBe(!high);
    expect(fromFile(id,raw.replace('20261231','20270101'),meta)[0].source_id).toBe(record.source_id);
  }
});
it('03.04 별도 임시 입력의 승인 거부 시 호출·저장 전에 중단한다',async()=>{
  const {mkdirSync,writeFileSync}=await import('node:fs');
  const {resolve}=await import('node:path');
  const {spawnSync}=await import('node:child_process');
  const cwd=resolve('artifacts','test-'+crypto.randomUUID());
  mkdirSync(resolve(cwd,'data/inbox'),{recursive:true});
  writeFileSync(resolve(cwd,'data/inbox/15113968.json'),JSON.stringify({approved:false}));
  const res=spawnSync(process.execPath,[resolve('tools/data.mjs'),'sample','15113968'],{cwd,encoding:'utf8',
    env:{APP_MODE:'demo',AI_MODE:'off',APP_AI_BUDGET_USD:'0'}});
  expect(res.status).toBe(1);
  expect(JSON.parse(res.stdout)).toMatchObject({code:'approval',calls:0,transport:'미실행',storage:'미실행'});
});
