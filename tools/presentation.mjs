import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from '@playwright/test';
const root='artifacts/';
const publicSlides=existsSync(root+'metrics-public.json')&&
 ['home-375','tuition-375','detail-375','plan-375','request-375','lesson-375','report-1280','activity-375','admin-1280']
 .every(name=>existsSync(root+'ui/codex-public-'+name+'.png'));
const metrics=JSON.parse(readFileSync(root+(publicSlides?'metrics-public.json':'metrics.json'),'utf8'));
if(publicSlides)assert.equal(metrics.catalog,'public');
const times=metrics.input_to_first_display_ms,refs=metrics.evidence;
assert.ok(metrics.mode==='demo'&&metrics.ai==='off'&&times.length===10&&times.every(Number.isSafeInteger));
assert.equal(metrics.max_ms,Math.max(...times));
assert.ok(refs.total>0&&refs.matched===refs.total&&refs.percent===100&&!refs.missing_or_mismatched.length);
const counts=readFileSync('data/verification.csv','utf8').split(/\r?\n/);
function rows(id){
 const r=counts.find(l=>l.includes(','+id+',')).split(',');
 assert.ok(r[4].includes('검증 성공')&&Number.isSafeInteger(Number(r[7])));
 return Number(r[7]).toLocaleString('ko-KR');
}
const template=readFileSync('tools/presentation.html','utf8').replace(/<!-- (public|examples) -->([\s\S]*?)<!-- end -->/g,
 (_,mode,content)=>mode===(publicSlides?'public':'examples')?content:'');
if(process.argv.includes('--public'))assert.ok(publicSlides,'공개 자료 시험 후 다시 만드세요.');
const output=template.replaceAll('src="10-',publicSlides?'src="public-':'src="10-')
 .replaceAll('합성 자료와 조건 검색을 사용했습니다.',publicSlides?'한국장학재단 공개 파일과 조건 검색을 사용했습니다.':'합성 자료와 조건 검색을 사용했습니다.')
 .replaceAll('원문 @@distinct종과 출처, 주소, 기준일을 대조했습니다.',publicSlides?'대학 382곳과 학과명 48개의 출처, 기준일과 원문을 대조했습니다.':'원문 @@distinct종과 출처, 주소, 기준일을 대조했습니다.')
 .replaceAll('첫 추천 시간',publicSlides?'첫 학과 목록 표시':'첫 추천 시간')
 .replaceAll('@@max',String(Math.max(...times))).replaceAll('@@min',String(Math.min(...times)))
 .replaceAll('@@above',String(metrics.over_180s)).replaceAll('@@refs',String(refs.matched)+' / '+String(refs.total))
 .replaceAll('@@distinct',String(refs.distinct)).replace(/@@rows(\d+)/g,(_,id)=>rows(id))
 .replace(/src="((?:public|10)-[a-z]+-(?:1280|375))"/g,(_,s)=>'src="data:image/png;base64,'+readFileSync(root+'ui/codex-'+s+'.png').toString('base64')+'"');
assert.ok(!output.includes('@@'));
const file=resolve(root,'presentation.html');
writeFileSync(file,output);
const browser=await chromium.launch({executablePath:process.env.E2E_CHROMIUM_PATH||undefined});
try{
 for(const width of [1280,375]){
  const page=await browser.newPage({viewport:{width,height:840},locale:'ko-KR',offline:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.name));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('external')});
  await page.goto(pathToFileURL(file).href);
  const slides=page.locator('section');
  assert.equal(await slides.count(),8);
  assert.equal(await page.evaluate(()=>[...document.querySelectorAll('section img')].length===9&&[...document.querySelectorAll('section img')].every(img=>img.complete&&img.naturalWidth>0)),true);
  for(let i=0;i<8;i++){
   const slide=slides.nth(i);
   assert.ok(await slide.isVisible());
   const fits=await page.evaluate(()=>{
    const s=document.querySelector('section:not([hidden])');
    return document.documentElement.scrollWidth<=innerWidth&&s.scrollWidth<=s.clientWidth+1&&
     (innerWidth<800||s.scrollHeight<=s.clientHeight+1)&&
     !s.querySelector('h1,h2').textContent.endsWith('.');
   });
   assert.ok(fits,'slide '+(i+1)+' @ '+width);
   await page.screenshot({path:root+'ui/codex-10-slide'+(i+1)+'-'+width+'.png',fullPage:true});
   await page.keyboard.press('ArrowRight');
  }
  await page.getByRole('button',{name:'이전'}).click();
  assert.ok(await slides.nth(6).isVisible());await page.keyboard.press('Home');
  assert.ok(await slides.first().isVisible());
  await page.locator('img').first().click();
  assert.ok(await page.locator('dialog').isVisible());
  assert.ok(await page.locator('dialog img').evaluate(async img=>{await img.decode();return img.naturalWidth>0}));
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('dialog').isVisible(),false);
  assert.deepEqual(errors,[]);
  await page.emulateMedia({media:'print'});assert.equal(await page.locator('section:visible').count(),8);
  await page.close();
  console.log(width+'px · 8장 · 이미지, 이동, 확대, 인쇄 뷰 확인');
 }
}finally{await browser.close()}
