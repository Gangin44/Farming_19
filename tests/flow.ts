import {expect,type Page} from '@playwright/test';
import {DatabaseSync} from 'node:sqlite';
export const actorId=(n:number)=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export function testDB(){
  const run=process.env.EEON_TEST_DB;
  if(!run||!/^[0-9a-f-]{36}$/.test(run))throw Error('격리 DB 없음');
  return new DatabaseSync(`artifacts/test-${run}.sqlite`);
}
export function flow(page:Page,baseURL:string){
  const request=async(path:string,data?:object,method=data?'POST':'GET',status=200)=>{
    const r=await page.request.fetch('/api/'+path,{method,data,headers:{Origin:baseURL}});
    expect(r.status(),method+' '+path).toBe(status);
    return (await r.json()).data;
  };
  const sign=(account:string)=>request('demo/session',{account});
  const register=async(role='student')=>{
    const credentials={email:crypto.randomUUID()+'@example.invalid',password:'Local-test-12345'};
    await request('auth/signup',{...credentials,role,terms:true,version:'v1'});
    await request('auth/verify_identity',{birth:'2010-01-01'});
    await request('consents',{purpose:'lesson',version:'v1'});
    if(role==='student')await request('me',{grade:'고1',region:'가상시 새봄구',interests:'코딩',achievement:'기초',goal:'웹 개발',needs:'학습'},'PATCH');
    else await request('me/mentor_profile',{major:'수학교육',subjects:'수학,국어',experience:'학습 지도',intro:'함께 풀어요',style:'온라인·대면',slots:[{day:'월',start:'13:00',end:'19:00'}]},'PUT');
    return {credentials,id:(await request('me')).user_id};
  };
  const screen=async(name:string)=>{
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:`artifacts/ui/codex-${name}-${page.viewportSize()?.width}.png`});
  };
  return {sign,register,request,screen};
}
export async function makeLesson(a:ReturnType<typeof flow>,m:ReturnType<typeof flow>,o:ReturnType<typeof flow>,mentor:string,hour=5){
 const payload={mentor_id:mentor,subject:'수학',request:'함께 함수 풀기',lesson_type:'online',starts_at:'2031-01-07T0'+hour+':00:00Z',ends_at:'2031-01-07T0'+(hour+1)+':00:00Z'};
 const {match_id}=await a.request('matches',payload);
 await m.request('matches/'+match_id+'/accept',{});
 const {lesson_id}=await o.request('matches/'+match_id+'/approve',{});
 return {match_id,lesson_id,path:'lessons/'+lesson_id};
}
export async function verifyMentor(m:ReturnType<typeof flow>,o:ReturnType<typeof flow>,mentor:string){
 await m.request('me/mentor_profile',{...(await m.request('me')).profile,slots:[{day:'화',start:'13:00',end:'19:00'}]},'PUT');
 await o.request('admin/mentors/'+mentor,{decision:'verified'},'PATCH');
}
