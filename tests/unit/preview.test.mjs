import {it,expect,vi,afterEach} from 'vitest';
import {readFileSync} from 'node:fs';
import {route} from '../../src/server/catalog/service';
import {makeAiService,aiConsultationInput} from '../../src/server/ai';
import {counselReply} from '../../src/server/ai/counsel';
import {requirePreview} from '../../src/server/preview';
vi.mock('server-only',()=>({}));
afterEach(()=>vi.unstubAllEnvs());
const account={role:'student',user_id:crypto.randomUUID(),allowed:['profile'],profile:{grade:'고1',region:'서울',goal:'웹 개발',interests:'코딩'}};
const source={source_mode:'file',source_url:'https://www.data.go.kr/data/15116988/fileData.do',provider:'한국장학재단',collected_on:'2026-01-02',source_updated_on:'2026-01-01',version:'1'};
const entry={...source,title:'예시 장학',dataset_id:'15116988',opportunity_id:crypto.randomUUID(),category:'장학',review:true,referenceOnly:true,candidate:false};
it('live 목록과 상세 분리, 신청 후보와 찜 필터에는 미심사 조회 없음 (모의)',async()=>{
  vi.stubEnv('APP_MODE','live');
  const catalog=vi.fn(async cmd=>cmd.op==='references'?{items:[entry],total:1}:[]);
  const get=(q,id)=>route({me:account,account:{read:async()=>account},catalog},new Request('https://example.invalid/'+q),['opportunities',id],{});
  expect(await get('')).toMatchObject({items:[entry],total:1,references:1,verified:0});
  expect(await get('',entry.opportunity_id)).toEqual(entry);
  catalog.mockClear();
  for(const key of ['candidate','saved','current'])expect((await get('?'+key+'=1')).items).toEqual([]);
  expect(catalog.mock.calls.every(([cmd])=>cmd.op!=='references')).toBe(true);
});
it('미심사 상담 카드는 모델·계획·저장 대상과 분리 (모의)',async()=>{
  const rpc=vi.fn(async()=>true),chat=vi.fn();
  const service=makeAiService({mode:'live',readAccount:async()=>account,rpc,api:{chat},
    fetchCatalog:async op=>op==='references'?{items:[entry]}:op==='candidates'?{items:[],total:0}:[]});
  const input=aiConsultationInput.parse({topic:'진로',question:'지금 장학금을 신청할 수 있나요?',dialogue:{}});
  const result=await service.consult(input),reply=counselReply(result,input,'');
  expect(reply.funding[0].source.as_of).toBe('2026-01-01');
  expect(reply.message).toContain('확인이 필요');expect(reply.generated).toBe(false);
  expect(result.plan).toEqual([]);expect(result.opportunities).toEqual([]);expect(chat).not.toHaveBeenCalled();
  expect(rpc).toHaveBeenCalledWith('save_recommendation',expect.objectContaining({items:[]}));
});
it('실자료 형식의 학교 등록금·직업·학과 근거 대조 (가상 행)',async()=>{
  const rows=[['대학','예시대학교','3071171'],['학과','컴퓨터공학과','MAJOR'],['직업','웹 개발자','jobs']].map(([kind,title,dataset_id])=>({...source,kind,title,dataset_id,id:crypto.randomUUID(),period:'2025',value:'1234.56'}));
  const ai=makeAiService({mode:'live',readAccount:async()=>account,rpc:async()=>true,fetchCatalog:async op=>op==='resources'?rows:op==='candidates'?{items:[]}:[]});
  for(const [question,title] of [['예시대학교 등록금','예시대학교'],['컴퓨터공학과 전공','컴퓨터공학과'],['웹 개발자 직업','웹 개발자']]){
    const input=aiConsultationInput.parse({topic:'진로',question,dialogue:{}});
    const reply=counselReply(await ai.consult(input),input,'');
    expect(reply.cards[0].title).toBe(title);
    if(question.includes('등록금'))expect(reply.message).toContain('1,234.56원');
  }
});
it('API 시험 플래그가 true가 아니면 거부, 시험 SQL은 인증·동의를 생성하지 않음',async()=>{
  for(const data of [null,false,'true'])await expect(requirePreview({rpc:async()=>({data})})).rejects.toThrow();
  await requirePreview({rpc:async()=>({data:true})});
  const sql=readFileSync('supabase/preview-only.sql','utf8');
  expect(sql).not.toMatch(/insert into public\.(identity_checks|consents)/i);
  expect(sql).toContain("current_setting('eeon.isolated_test',true)");
});