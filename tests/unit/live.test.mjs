import {it,expect,vi} from 'vitest';
import {live} from '../../src/server/live';
import {makeAiService,aiRecommendationsInput} from '../../src/server/ai';
import {client} from '../../src/server/live-auth';

vi.mock('server-only',()=>({}));
vi.mock('../../src/server/live-auth',()=>({client:vi.fn()}));
it('01~04 사용자 세션 RPC 연결과 추천 저장 매개변수 (Supabase 모의)',async()=>{
  const me={user_id:crypto.randomUUID(),role:'student'};
  const profile={grade:'고1',region:'서울',goal:'언어',interests:'독서',achievement:'기초',needs:''};
  const request_id=crypto.randomUUID();
  const source_id=crypto.randomUUID();
  const query={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),maybeSingle:async()=>({data:me})};
  const rpc=vi.fn(async (name,{cmd}={})=>{
    if(name==='my_account')return {data:{...me,profile,allowed:['profile']}};
    if(name==='ai_candidates')return {data:{items:[],total:0,next_cursor:null}};
    if(name==='ai_cases')return {data:[]};
    if(name==='support_action')return {data:cmd.op==='resources'?[{id:source_id,kind:'학습자료',title:'독서',subject:'언어',
      source_mode:'file',source_url:'https://test.example/reading',provider:'fixture',collected_on:'2026-12-18',version:'1'}]:[]};
    if(name==='save_recommendation')return {data:true};
    return {error:{code:'P0001',message:'forbidden'}};
  });
  client.mockResolvedValue({auth:{getUser:async()=>({data:{user:{id:me.user_id}}})},from:()=>query,rpc});
  const store=await live({policy:'test_only'});
  expect(query.eq.mock.calls).toEqual([['user_id',me.user_id],['environment','test_only'],['test_allowed',true]]);
  const ai=makeAiService({mode:'live',readAccount:store.account.read,fetchCatalog:(op,args)=>store.catalog({op,...args}),rpc:store.rpc});
  const r=await ai.recommend(aiRecommendationsInput.parse({request_id}));
  expect(r.content).toMatchObject([{id:source_id,title:'독서'}]);
  expect(rpc).toHaveBeenCalledWith('ai_candidates',{school_grade:10,area:'서울',page_size:12,offset_n:0});
  expect(rpc).toHaveBeenCalledWith('ai_cases');
  expect(rpc).toHaveBeenCalledWith('support_action',{cmd:{op:'admission_rules'}});
  expect(rpc).toHaveBeenCalledWith('save_recommendation',{rid:request_id,task:'recommendations',model_name:'rules',items:[{source_id,resource_id:source_id}]});
  await expect(store.rpc('invalid',{})).rejects.toMatchObject({code:'forbidden'});
});
