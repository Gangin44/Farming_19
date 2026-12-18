import {expect,test} from '@playwright/test';
import {writeFileSync} from 'node:fs';
import {parse} from 'csv-parse/sync';
import {flow,testDB} from '../flow';
import {inbox} from '../../tools/providers/inbox.mjs';
import type {RecommendationResult} from '../../src/server/ai';

type RecordRow=Record<string,string>;
const profiles=[
 ['코딩','웹 개발'],['로봇','앱 개발'],['수학','기계 설계'],['독서','글쓰기'],['과학','환경 연구'],
 ['미술','화면 설계'],['경제','경제 분석'],['상담','진로 교육'],['봉사','지역 활동'],['데이터','웹 개발']
];
// Read original approved inputs independently of the normalization code. Report only aggregate counts and opaque IDs.
function original(id:string){
  const config=JSON.parse(inbox(id+'.json'));
  if(config.approved!==true)throw Error('공개 자료 미승인');
  const rows=parse(inbox(id+'.csv',config.encoding),{bom:true,trim:true,skip_empty_lines:true,columns:true}) as RecordRow[];
  return {id,rows,asOf:config.asOf,year:String(config.year),version:config.version};
}
test('10 공개 자료 · 입력부터 첫 표시까지 10명과 원본 CSV 전수 대조',async({browser,baseURL})=>{
  test.setTimeout(180000);
  const schools=original('3071171'),high=original('15116988'),college=original('15028252');
  const bySchool=new Map(schools.rows.map(r=>[r.대학명,r]));
  expect(bySchool.size).toBe(382);
  const db=testDB(),times:number[]=[],mismatches=new Set<string>(),distinct=new Set<string>();
  let total=0,matched=0,chosen=0;
  try{
    for(const [interests,goal] of profiles){
      const p=await browser.newPage({baseURL,locale:'ko-KR',viewport:{width:375,height:840}});
      try{
        const {request}=flow(p,baseURL!);
        await request('auth/signup',{email:crypto.randomUUID()+'@example.invalid',password:crypto.randomUUID()+'Aa1!',role:'student',terms:true,version:'v1'});
        await request('auth/verify_identity',{birth:'2010-01-01'});
        await p.goto('/me');
        await expect(p.getByLabel('학년')).toBeVisible();
        const begin=performance.now();
        for(const [label,value] of Object.entries({'학년':'고1','지역':'서울','관심 분야':interests,'학업 성취도':'기초','직업 목표':goal,'지원 필요':'학습'}))
          await p.getByLabel(label).fill(value);
        await p.getByRole('button',{name:'정보 저장'}).click();
        await expect(p.getByText('정보를 저장했어요.')).toBeVisible();
        const pending=p.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/recommendations'));
        await p.goto('/recommendations',{waitUntil:'domcontentloaded'});
        await p.locator('.published .fieldEntry summary').first().waitFor({state:'visible'});
        times.push(Math.round(performance.now()-begin));
        const data:RecommendationResult=(await (await pending).json()).data;
        expect(data.published&&data.fallback).toBe(true);
        await expect(p.locator('.published .fieldEntry summary strong').first()).toHaveText(data.majors[0].title);
        expect(data.opportunities.length+data.cases.length+data.groups.length).toBe(0);
        const lookup=db.prepare("select snapshot from sources join current_sources using(source_id) where source_id=?");
        const notice=db.prepare("select payload from opportunities join current_sources using(source_id) where opportunity_id=?");
        const refs=new Map(data.evidence.map(r=>[r.source_id,r]));
        expect(refs.size).toBe(430);expect(refs.size).toBe(data.evidence.length);
        const items=[...data.majors,...data.universities,...data.careers,...data.content,...data.roadmap,...data.qualifications,...data.opportunities];
        const byId=new Map(items.map(i=>[i.id,i]));
        const ids=new Set([...data.selected_ids,...data.source_ids,...data.plan.map(i=>i.source_id),...items.flatMap(i=>i.source_ids),...refs.keys()]);
        chosen+=data.selected_ids.length;
        for(const id of ids){
          distinct.add(id);total++;
          const ref=refs.get(id),item=byId.get(id),saved=lookup.get(id);
          if(!ref||!item||!saved){mismatches.add(id);continue}
          const stored=JSON.parse(String(saved.snapshot));
          let file=schools,valid=false;
          if(item.fieldMention&&item.exampleId){
            const offer=notice.get(item.exampleId);
            if(!offer){mismatches.add(id);continue}
            const source=JSON.parse(String(offer.payload));
            file=source.dataset_id===high.id?high:college;
            valid=source.dataset_id===file.id&&item.exampleTitle===source.title&&file.rows.some(row=>
              row.상품명===source.title&&row.운영기관명===source.metadata.agency&&
              row.모집시작일.replaceAll('-','')===source.starts_on.replaceAll('-','')&&
              Object.values(row).some(s=>s.includes(item.title)));
          }else{
            const row=bySchool.get(item.title);
            valid=!!row&&item.kind==='대학'&&item.tuition===row['평균등록금(원)'].replaceAll(',','')&&
              item.region===row.지역별&&item.year===schools.year&&item.schoolType===row.학제별&&item.establishment===row.설립별;
          }
          if(valid&&ref.mode==='file'&&ref.provider==='한국장학재단'&&ref.title===item.title&&stored.title===ref.title&&
            ref.url==='https://www.data.go.kr/data/'+file.id+'/fileData.do'&&ref.url===stored.source_url&&
            ref.as_of===file.asOf&&ref.version===file.version&&ref.collected_on===stored.collected_on)matched++;
          else mismatches.add(id);
        }
      }finally{await p.close()}
    }
  }finally{db.close()}
  const result={mode:'demo',ai:'off',catalog:'public',input_to_first_display_ms:times,max_ms:Math.max(...times),
    over_180s:times.filter(t=>t>180000).length,evidence:{matched,total,distinct:distinct.size,selected:chosen,
      percent:total?matched*100/total:null,missing_or_mismatched:[...mismatches]}};
  writeFileSync('artifacts/metrics-public.json',JSON.stringify(result,null,2)+'\n');
  expect(times.length).toBe(10);expect(result.over_180s).toBe(0);expect(total).toBe(4300);
  expect(chosen).toBeGreaterThan(0);expect(mismatches.size).toBe(0);expect(matched).toBe(total);
});
