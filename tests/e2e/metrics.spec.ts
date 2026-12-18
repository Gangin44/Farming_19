import {test,expect} from '@playwright/test';
import {writeFileSync} from 'node:fs';
import {flow,testDB} from '../flow';
import type {RecommendationResult} from '../../src/server/ai';
const profiles=[
 ['코딩','웹 개발'],['로봇','앱 개발'],['수학','기계 설계'],['독서','글쓰기'],['과학','환경 연구'],
 ['미술','화면 설계'],['경제','경제 분석'],['상담','진로 교육'],['봉사','지역 활동'],['데이터','웹 개발']
];
test('10 입력부터 첫 표시까지 10명 · 반환한 근거 전수 대조',async({browser,baseURL})=>{
 test.setTimeout(180000);
 const times:number[]=[],mismatches=new Set<string>(),distinct=new Set<string>();
 let total=0,matched=0;
 const db=testDB();
 try{
  for(const [interests,goal] of profiles){
   const p=await browser.newPage({baseURL,locale:'ko-KR',viewport:{width:375,height:840}});
   try{
    const {request}=flow(p,baseURL!);
    await request('auth/signup',{email:crypto.randomUUID()+'@example.invalid',password:'Synthetic-test-12345',role:'student',terms:true,version:'v1'});
    await request('auth/verify_identity',{birth:'2010-01-01'});
    await p.goto('/me');
    await expect(p.getByLabel('학년')).toBeVisible();
    const begin=performance.now();
    for(const [label,value] of Object.entries({'학년':'고1','지역':'가상시 새봄구','관심 분야':interests,'학업 성취도':'기초','직업 목표':goal,'지원 필요':'학습'}))
     await p.getByLabel(label).fill(value);
    await p.getByRole('button',{name:'정보 저장'}).click();
    await expect(p.getByText('정보를 저장했어요.')).toBeVisible();
    const res=p.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/recommendations'));
    await p.goto('/recommendations',{waitUntil:'domcontentloaded'});
    await p.locator('.recChosen h2').waitFor({state:'visible'});
    times.push(Math.round(performance.now()-begin));
    const data:RecommendationResult=(await (await res).json()).data;
    expect(data.fallback).toBe(true);expect(data.cases).toHaveLength(5);
    await expect(p.locator('.recChosen h2')).toHaveText(data.careers[0].title);
    const refs=new Map(data.evidence.map(r=>[r.source_id,r]));
    expect(refs.size).toEqual(data.evidence.length);
    const items=[...data.careers,...data.majors,...data.content,...data.universities,...data.qualifications,...data.roadmap,...data.opportunities];
    const used=[...data.selected_ids,...data.source_ids,...data.cases.map(c=>c.source_id),...data.plan.map(t=>t.source_id),...items.flatMap(m=>m.source_ids)];
    for(const id of new Set([...used,...refs.keys()])){
     total++;distinct.add(id);
     const ref=refs.get(id);
     const s=db.prepare('select snapshot from sources where source_id=?').get(id);
     if(ref&&s){
      const r=JSON.parse(String(s.snapshot));
      const title=r.title||r.goal||r.career_group||[r.school,r.major,r.track].filter(Boolean).join(' ');
      const notices=data.opportunities.filter(x=>x.source_ids.includes(id));
      if(ref.mode==='demo'&&r.source_mode===ref.mode&&r.provider===ref.provider&&r.source_url===ref.url&&
       r.collected_on===ref.collected_on&&r.source_updated_on===ref.as_of&&r.version===ref.version&&title===ref.title&&
       notices.every(x=>x.title===title&&x.benefit===r.benefit&&x.apply_url===r.apply_url&&x.deadline===(r.continuous?'상시':r.ends_on))){
       matched++;continue;
      }
     }
     mismatches.add(id);
    }
   }finally{await p.close()}
  }
  const metrics={mode:'demo',ai:'off',input_to_first_display_ms:times,max_ms:Math.max(...times),over_180s:times.filter(t=>t>180000).length,
   evidence:{matched,total,distinct:distinct.size,percent:total?100*matched/total:null,missing_or_mismatched:[...mismatches]}};
  writeFileSync('artifacts/metrics.json',JSON.stringify(metrics,null,2)+'\n');
  expect(times).toHaveLength(10);expect(metrics.over_180s).toBe(0);expect(total).toBeGreaterThan(0);
  expect(mismatches.size).toBe(0);expect(matched).toBe(total);
 }finally{db.close()}
});
test('10 지원 필요만 다른 두 학생의 진로 선택지와 순서',async({browser,baseURL})=>{
 const pages=await Promise.all([browser.newPage({baseURL}),browser.newPage({baseURL})]);
 try{
  const results=await Promise.all(pages.map(async(p,i)=>{
   const x=flow(p,baseURL!);await x.register();
   await x.request('me',{...(await x.request('me')).profile,needs:i?'가정 형편상 교육비와 교재비 지원 필요':'지원 필요 없음'},'PATCH');
   const data:RecommendationResult=await x.request('recommendations',{math_score:68,language_score:81,preview:true});
   expect(data.groups.length).toBeGreaterThan(0);
   return [data.groups,data.careers,data.majors,data.cases];
  }));
  expect(results[0]).toEqual(results[1]);
 }finally{await Promise.all(pages.map(p=>p.close()))}
});
