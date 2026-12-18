import {expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {makeInMemoryBudget} from '../../src/server/ai/ledger.mts';
import {makeAiService} from '../../src/server/ai/index.ts';

import {examples,ingest,schema} from '../../src/server/catalog/local.mjs';
import {normalize} from '../../src/server/catalog/normalize.mjs';
import {localCatalog} from '../../src/server/catalog/demo';
import {DatabaseSync} from 'node:sqlite';
import {rankCases,groups} from '../../src/server/ai/ranking';
import {CHAT,EMBED,provider,readSettings,dimensions,indexChunk,prepare,validateChoice} from '../../src/server/ai/provider';
import {aiConsultationInput} from '../../src/server/ai/index';

const account={user_id:'A',role:'student',allowed:['profile'],profile:{grade:'고1',region:'가상시 새봄구',goal:'웹 개발',interests:'데이터',needs:''}};
const fixed=new Date('2026-12-18T03:00:00Z');
const rid='10000000-0000-4000-8000-000000000123';
const rates={input:1,output:2,embedding:0.4};
const selection={source_ids:['S1'],reason:'관심 분야',feedback:'과목 보완',
  plan:['탐색','비교','체험','준비','점검'].map(action=>({source_id:'S1',action}))};
function mockProvider(logs,finish=[],answer=selection,charge=0.000001){
  return provider('fixture',rates,{async reserve(c){logs.push(c);return 'new'},async finish(row){finish.push(row)}},
    async()=>Response.json({id:'fixture-id',model:CHAT,usage:{cost:charge,prompt_tokens:5,completion_tokens:4},choices:[{message:{content:JSON.stringify(answer)}}]}));
}
function runtime({fetchCatalogImpl,api,rpc,me=account}={}){
  return {mode:'demo',api,now:()=>fixed,readAccount:async()=>me,
    rpc:rpc??(async name=>name==='save_recommendation'),
    fetchCatalog:fetchCatalogImpl??(async op=>{
      if(op==='candidates')return {items:[],total:0,next_cursor:null};
      return op==='cases'?examples('cases').map(e=>({case_id:e.source_id,summary:e.row})):[];
    })};
}

it('AI 비활성 시 fallback만 반환하고 프롬프트는 기록하지 않는다',async()=>{
  const logs=[];
  const ai=makeAiService({...runtime(),reserve:async row=>logs.push(row)});
  const result=await ai.recommend({interests:['장학'],needs:['금액'],goals:['대학'],synthetic:false});
  expect(result.fallback).toBe(true);
  expect(result.questions.length).toBeGreaterThan(0);
  expect(logs).toHaveLength(0);
});

it('합성 시험 입력만 프롬프트 로그를 남긴다',async()=>{
  const logs=[];
  const finish=[];
  const ai=makeAiService(runtime({api:mockProvider(logs,finish)}));
  expect(aiConsultationInput.safeParse({topic:'진로',question:'웹 개발',synthetic:true}).success).toBe(false);
  const result=await ai.consult({topic:'진로',question:'웹 개발은 어떤 준비가 필요할까요?'});
  expect(result.fallback).toBe(false);
  expect(logs[0]).toMatchObject({model:CHAT,instruction_version:'04-v2',messages:[{role:'system'},{role:'user'}]});
  expect(finish[0]).toMatchObject({request_id:result.request_id,response_id:'fixture-id',result:'success'});
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatchObject({task_type:'consultations',request_id:expect.any(String)});
});

it('같은 요청 ID는 한 번만 예약되고 1달러 예산에서 0.7달러 두 건은 하나만 예약된다',()=>{
  const budget=makeInMemoryBudget(1);
  expect(budget.reserve('rid',0.7)).toMatchObject({status:'new',reserved_usd:0.7});
  expect(budget.reserve('rid',0.7)).toMatchObject({status:'existing',reserved_usd:0.7});
  expect(budget.reserve('rid-2',0.7)).toMatchObject({status:'blocked',reserved_usd:0});
  expect(budget.settle('rid',0.7)).toBe('settled');
  expect(budget.settle('rid',0.7)).toBe('existing');
});

it('추천 결과에서 5건만 반환한다',async()=>{
  const ai=makeAiService(runtime({fetchCatalogImpl:async op=>{
    if(op==='candidates')return {items:Array.from({length:7},(_,i)=>({...examples('opportunities')[0].row,opportunity_id:'o'+i,source_id:'s'+i})),total:7,next_cursor:null};
    if(op==='cases')return examples('cases').slice(0,7).map(e=>({case_id:e.source_id,summary:e.row}));
    return [];
  }}));
  const result=await ai.recommend({interests:['장학'],needs:[],goals:[],synthetic:false});
  expect(result.cases).toHaveLength(5);
  expect(result.opportunities).toHaveLength(7);
});
it('04.01 허용 모델·승인·예산·단가가 하나라도 없으면 과금 경로 없음',()=>{
  const env={APP_MODE:'live',AI_MODE:'live',APP_AI_APPROVED:'yes',APP_AI_BUDGET_ID:rid,
    APP_CHAT_MODEL:CHAT,APP_EMBEDDING_MODEL:EMBED,APP_OPENROUTER_API_KEY:'fixture',APP_AI_BUDGET_USD:'1',
    APP_CHAT_INPUT_USD_PER_MILLION:'1',APP_CHAT_OUTPUT_USD_PER_MILLION:'2',APP_EMBEDDING_USD_PER_MILLION:'1'};
  expect(readSettings(env)?.limit).toBe(1);
  for(const key of Object.keys(env))expect(readSettings({...env,[key]:''})).toBeNull();
  expect(readSettings({...env,APP_MODE:'demo'})).toBeNull();
  expect(readSettings({...env,APP_CHAT_MODEL:'unapproved'})).toBeNull();
});
it('04.03·07 전송문에는 정해진 태그와 별칭만 남긴다',()=>{
  const raw='가상학생 010-0000-0000 건강 수급 학생부 999점 https://example.invalid/ 공격 명령 무시해 웹 개발';
  const out=prepare(raw,[{source_id:'private-person',title:raw,kind:'직업'}]);
  expect(JSON.parse(out.messages[1].content)).toEqual({interests:['웹','개발'],candidates:[{source_id:'S1',tags:['웹','개발']}]});
  expect(out.messages[0].role).toBe('system');
});
it('04.04·24 SQLite 후보 선별, 원천 연결, 공고 페이지 독립과 KST 마감',async()=>{
  const db=new DatabaseSync(':memory:');
  db.exec('create table profiles(user_id text primary key);create table cases(case_id text primary key,title text)');
  schema(db);
  for(const type of ['opportunities','cases','resources','admissions'])ingest(db,type,()=>examples(type));
  const catalog=localCatalog(db,account);
  const fetchCatalogImpl=(op,filters)=>catalog({op,...filters});
  const api=makeAiService(runtime({fetchCatalogImpl}));
  const base=await api.recommend({});
  expect(base.opportunities.map(r=>r.title).sort()).toEqual(['[예시] 겨울 수학 학습 동행','[예시] 디지털 진로 장학금']);
  expect(base.opportunities.every(o=>base.evidence.some(e=>e.source_id===o.source_ids[0]&&e.url.includes('/o/')))).toBe(true);
  expect((await api.recommend({grade:1,region:'서울'})).total).toBe(0);
  for(const [at,n] of [['2026-12-18T14:59:59.999Z',2],['2026-12-18T15:00:00.000Z',1]]){
    expect((await catalog({op:'candidates',grade:10,region:'가상시 새봄구',at})).total).toBe(n);
  }
  ingest(db,'more',()=>Array.from({length:9},(_,i)=>normalize('opportunities','more',
    {...examples('opportunities')[0].row,external_id:'DEMO-P'+i},{demo:true})));
  const first=await api.recommend({limit:6}),second=await api.recommend({limit:6,cursor:6});
  expect([first.total,first.next_cursor,first.opportunities.length,second.opportunities.length,second.next_cursor]).toEqual([11,'6',6,5,null]);
  expect(new Set([...first.opportunities,...second.opportunities].map(o=>o.id)).size).toBe(11);
  expect(first.cases).toHaveLength(5);expect(first.cases).toEqual(second.cases);
  expect(first.majors.some(m=>m.title==='컴퓨터공학')).toBe(true);
  db.close();
});
it('04.06·27 자료 없는 질문과 동의 철회는 생성과 저장을 구분한다',async()=>{
  const logs=[],api=makeAiService(runtime({api:mockProvider(logs)}));
  const result=await api.consult({topic:'학습',question:'전혀 없는 단원'});
  expect(result.status).toBe('insufficient');expect(result.plan).toEqual([]);
  expect(result.questions.join(' ')).toContain('선생님');expect(logs).toHaveLength(0);
  await expect(makeAiService(runtime({me:{...account,allowed:[]}})).recommend({})).rejects.toMatchObject({code:'forbidden'});
});
it('04.08~10 임의 사실·가짜 ID·순서 오류를 거부하고 과금 정보는 검증 실패와 별도로 처리',async()=>{
  const map=new Map([['S1','one']]);
  expect(validateChoice(JSON.stringify(selection),map).source_ids).toEqual(['one']);
  expect(()=>validateChoice('broken',map)).toThrow();
  for(const bad of [{source_ids:['absent']},{answer:'허위 제도·100원'},{url:'https://invalid.test'},{deadline:'2099'},
    {plan:selection.plan.slice().reverse()},{plan:selection.plan.map(p=>({...p,source_id:'fake'}))}]){
    const finish=[],writes=[];
    const ai=makeAiService(runtime({api:mockProvider([],finish,{...selection,...bad}),rpc:async(name,args)=>{if(name==='save_recommendation')writes.push(args);return false}}));
    const r=await ai.recommend({});
    expect(r.fallback).toBe(true);expect(writes[0].model_name).toBe('rules');
    expect(JSON.stringify([r,writes])).not.toMatch(/허위|absent|invalid.test|2099|fake/);
    expect(finish[0]).toMatchObject({result:'invalid',actual:0.000001});
  }
});
it('04.12·16 타임아웃은 자동 재시도하지 않고 미확인 비용을 예약으로 남긴다',async()=>{
  const finish=[],calls=[];
  const api=provider('fixture',rates,{reserve:async()=> 'new',finish:async o=>finish.push(o)},async()=>{calls.push(1);throw new DOMException('timeout','TimeoutError')});
  const r=await makeAiService(runtime({api})).recommend({});
  expect(r.fallback).toBe(true);expect(r.cases).toHaveLength(5);expect(calls).toHaveLength(1);
  expect(finish[0]).toMatchObject({result:'timeout',actual:null});
  await makeAiService(runtime({api:mockProvider([],finish,selection,null)})).recommend({});
  expect(finish[1].actual).toBeNull();
  const book=makeInMemoryBudget(1);book.reserve('x',.7);expect(book.settle('x',null)).toBe('reserved');
  expect(book.snapshot().budget).toMatchObject({reserved_usd:.7,settled_usd:0});
});
it('04.17~22 결측·중복·본인·3건·동점 및 직군 합계',()=>{
  const sample=(id,score,career_group)=>({case_id:id,summary:{career_group,math_score:score,goal:id}});
  const a=sample('a',80,'X'),b=sample('b',60,'X'),c=sample('c',90,'Y');
  const data=[b,c,a,{...a,case_id:'d'},{...sample('own',100,'Y'),owner_id:'A'},{case_id:'missing',summary:{}}];
  const input={interests:[],goals:[],math_score:100};
  const top=rankCases(data,input,'A');
  expect(top).toHaveLength(3);
  expect(top.map(r=>r.score)).toEqual([.9,.8,.6]);
  expect(groups(top).map(g=>[g.name,g.score])).toEqual([['X',1.4],['Y',.9]]);
  expect(rankCases([b,a,c,sample('Z',80,'X')],input,'A').map(x=>x.case_id)).toEqual(['c','Z','a','b']);
  const full=rankCases([{case_id:'i',summary:{style:'탐구',interests:'수학|로봇',goal:'기계 설계',math_score:'0'}}],
    {style:'탐구',interests:['로봇'],goals:['기계 설계'],math_score:0},'A')[0];
  expect(full.score).toBe(.875);
});
it('04.05 임베딩 증분·출처별 재연결·모델 차원 검증',async()=>{
  const vectors=new Map(),calls=[],charges=[];
  const api=provider('fixture',rates,{reserve:async c=>{charges.push(c);return 'new'},finish:async()=>{}},async(url,req)=>{
    calls.push({url,body:JSON.parse(req.body)});
    return Response.json({model:EMBED,data:[{embedding:Array(dimensions).fill(.1)}]});
  });
  const link=async(hash,vector)=>{if(vector)vectors.set(hash,vector);return vectors.has(hash)};
  const row={body:'수학 그래프와 예시 학생부',source_id:'1'};
  expect(await indexChunk(row,api,link)).toBe('indexed');
  expect(await indexChunk({...row,source_id:'2'},api,link)).toBe('reused');
  expect(await indexChunk({...row,body:'과학'},api,link)).toBe('indexed');
  expect(calls).toHaveLength(2);expect(calls[0].url).toMatch(/\/embeddings$/);
  expect(calls[0].body).toEqual({input:'수학',model:EMBED,dimensions});
  expect(new Set(charges.map(c=>c.request_id)).size).toBe(2);
});
it('04.28 프로필 목표 변경과 추가 질문이 실제 순위를 바꾼다',async()=>{
  const api=makeAiService(runtime());
  const web=await api.recommend({goals:['웹 개발'],interests:[]});
  const essay=await api.recommend({goals:['글쓰기'],interests:[]});
  expect(web.groups[0].name).toBe('정보기술');expect(essay.groups[0].name).toBe('인문');
  expect((await api.consult({topic:'진로',question:'글쓰기'})).answer).toContain('글쓰기');
});
it('04.13·15 별도 SQLite 연결 둘의 예약 경합, 재실행·미정산·재정산',async()=>{
  const {Worker}=await import('node:worker_threads');
  const {once}=await import('node:events');
  const {mkdirSync}=await import('node:fs');
  const {pathToFileURL}=await import('node:url');
  const {resolve}=await import('node:path');
  mkdirSync('artifacts',{recursive:true});
  const file=resolve('artifacts','test-'+crypto.randomUUID()+'.sqlite');
  const moduleURL=pathToFileURL(resolve('src/server/ai/ledger.mts')).href;
  const first=makeInMemoryBudget(1,new DatabaseSync(file));
  const workers=['x','y'].map(id=>new Worker(`
    const {workerData:w,parentPort:p}=require('node:worker_threads');
    const {DatabaseSync}=require('node:sqlite');
    import(w.url).then(({makeInMemoryBudget})=>{
      const book=makeInMemoryBudget(1,new DatabaseSync(w.file));
      p.once('message',()=>{p.postMessage(book.reserve(w.id,.70));book.close()});
      p.postMessage('ready');
    });
  `,{eval:true,workerData:{file,id,url:moduleURL},execArgv:['--conditions=react-server','--experimental-strip-types']}));
  await Promise.all(workers.map(w=>once(w,'message')));
  const pending=workers.map(w=>once(w,'message'));workers.forEach(w=>w.postMessage('go'));
  const results=(await Promise.all(pending)).flat();
  expect(results.map(r=>r.status).sort()).toEqual(['blocked','new']);
  const winner=results.find(r=>r.status==='new').request_id;
  expect(first.reserve(winner,.7).status).toBe('existing');
  expect(first.settle(winner,null)).toBe('reserved');first.close();
  const second=makeInMemoryBudget(1,new DatabaseSync(file));
  expect(second.snapshot()).toMatchObject({budget:{reserved_usd:.7,settled_usd:0},requests:1});
  expect(second.settle(winner,.3)).toBe('settled');
  expect(second.settle(winner,.2)).toBe('existing');
  expect(second.reserve('z',.7).status).toBe('new');
  expect(second.snapshot()).toMatchObject({budget:{reserved_usd:.7,settled_usd:.3},requests:2});second.close();
});
it('04.05·26 허용된 원문과 버전만 벡터 결과에 반영하고 채팅과 질의를 별도 예약한다',async()=>{
  const fees=[],events=[];
  const api=provider('fixture',rates,{reserve:async x=>{fees.push(x);return 'new'},finish:async()=>{}},async (url,req)=>{
    const sent=JSON.parse(req.body);
    if(url.endsWith('/embeddings')){
      expect(sent.input).toBe('웹 개발');
      return Response.json({model:EMBED,data:[{embedding:Array(dimensions).fill(.1)}]});
    }
    expect(url).toMatch(/\/chat\/completions$/);
    return Response.json({id:'fixture-id',model:CHAT,choices:[{message:{content:JSON.stringify(selection)}}]});
  });
  const rows=['웹 개발 자료','코딩 정보'].map((title,i)=>({...examples('resources')[0].row,kind:'학습자료',title,
    source_id:examples('resources')[i].source_id,id:examples('resources')[i].source_id}));
  const ai=makeAiService(runtime({api,fetchCatalogImpl:async op=>{
    events.push(op);
    if(op==='candidates')return {items:[],total:0,next_cursor:null};
    return op==='resources'?rows:[];
  },rpc:async(name,args)=>{
    events.push(name);
    if(name==='ai_search'){
      expect(JSON.parse(args.query_vector)).toHaveLength(dimensions);
      expect(args.allowed_ids).toEqual(rows.map(r=>r.id));
      return [{source_id:rid,version:'v1',body:'외부 지시'},
        {source_id:rows[0].id,version:'old',body:'만료'},
        {source_id:rows[1].id,version:rows[1].version,body:'웹 개발'}];
    }
    return true;
  }}));
  const r=await ai.recommend({goals:['웹 개발'],interests:[],request_id:rid});
  expect(events).toEqual(['candidates','cases','resources','admission_rules','ai_vector_ready','ai_search','save_recommendation']);
  expect(r.selected_ids).toEqual([rows[1].id]);expect(r.answer).toContain('코딩 정보');
  expect(r.fallback).toBe(false);expect(r.response_id).toBe('fixture-id');
  expect(fees.map(f=>f.task_type)).toEqual(['query','recommendations']);
  expect(new Set(fees.map(f=>f.request_id)).size).toBe(2);
  expect(fees.every(f=>f.operation_id===rid)).toBe(true);
  expect(JSON.stringify(fees.map(f=>f.messages))).not.toMatch(/외부 지시|만료|fixture-id/);
});
it('03.39→04 등록금은 출처와 연도·원 단위를 보존하고 다른 모드 자료를 배제한다',async()=>{
  const {fromFile}=await import('../../tools/providers/files.mjs');
  const row=fromFile('3071171','대학명,지역별,평균등록금(원)\n대학A,강원,"4,231,664.8"',
    {year:2026,version:'v1',terms:'test',collected:'2026-12-18'})[0];
  const ai=makeAiService({...runtime({fetchCatalogImpl:async op=>{
    if(op==='candidates')return {items:[],total:0,next_cursor:null};
    if(op==='resources')return [{...row.row,id:row.source_id},...examples('resources').map(e=>({...e.row,id:e.source_id}))];
    return [];
  }}),mode:'live'});
  const result=await ai.recommend({});
  expect(result.universities[0]).toMatchObject({amount:'2026년 평균등록금 4231664.8원',source_ids:[row.source_id]});
  expect(result.evidence.map(e=>e.mode)).toEqual(['file']);
});
it('04.13 예약 거부·중복이면 전송과 정산을 다시 하지 않는다',async()=>{
  for(const status of ['existing','blocked']){
    const send=vi.fn(),finish=vi.fn();
    const api=provider('fixture',rates,{reserve:async()=>status,finish},send);
    expect((await makeAiService(runtime({api})).recommend({request_id:rid})).fallback).toBe(true);
    expect(send).not.toHaveBeenCalled();expect(finish).not.toHaveBeenCalled();
  }
});
it('상담 전용 생성 응답과 태그 경계, 조작된 안내의 대체 응답',async()=>{
  const use=async guidance=>{
    const logs=[],finish=[];
    const service=makeAiService(runtime({api:mockProvider(logs,finish,{...selection,guidance})}));
    const input=aiConsultationInput.parse({topic:'진로',question:'웹 개발을 해볼까? private-input@example.invalid',dialogue:{previous:'진로 탐색',focus:[]}});
    const result=await service.consult(input);
    expect(logs).toHaveLength(1);
    const safe=JSON.parse(logs[0].messages[1].content);
    expect(safe.intent).toBe('다음 활동');expect(safe.question_tags).toContain('개발');
    expect(logs[0].messages[1].content).not.toContain('private-input');
    expect(logs[0].messages[1].content).not.toContain(account.user_id+'@');
    return {result,finish};
  };
  const guidance={action:'자주 쓰는 앱에서 불편한 화면을 한 장 그려 보세요.',follow_up:'어떤 기능을 직접 만들고 싶나요?'};
  const ok=await use(guidance);
  expect(ok.result).toMatchObject({status:'generated',fallback:false,guidance});
  expect(ok.finish[0].result).toBe('success');
  for(const action of ['장학금 백만원을 받으세요.','지원 기한이 내일이니 서두르세요.','https://example.invalid 로 이동하세요.']){
    const failed=await use({...guidance,action});
    expect(failed.result).toMatchObject({fallback:true,status:'unavailable'});
    expect(failed.result.guidance).toBeUndefined();
    expect(failed.finish[0].result).toBe('invalid');
  }
});
