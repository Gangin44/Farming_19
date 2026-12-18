import {test,expect} from '@playwright/test';
import {categories} from '../../src/lib/support';
for(const width of [375,1280])test(`03 ${width} 지원정보 검색·찜·활동·신고`,async({page,baseURL})=>{
  await page.setViewportSize({width,height:840});
  const headers={Origin:baseURL!};
  const sign=(account:string)=>page.request.post('/api/demo/session',{headers,data:{account}});
  const get=async(path:string)=>(await (await page.request.get('/api/'+path)).json()).data;
  const student=width===375?'A':'B';await sign(student);
  const reimport=()=>page.request.post('/api/demo/reimport',{headers,data:{dataset:'opportunities'}});
  expect((await reimport()).status()).toBe(403);
  const all=await get('opportunities');expect(all.total).toBe(6);
  expect((await get('opportunities?candidate=1')).total).toBe(2);
  expect((await get('opportunities?candidate=1&grade=1&region=서울')).total).toBe(0);
  expect((await get('resources?kind=지역집계')).items[0]).toMatchObject({unit:'명',value:'6',period:'2026-11'});
  expect((await get('admission_rules?track=정시')).total).toBe(1);
  await page.goto('/support');await expect(page.locator('.notice')).toHaveCount(6);
  await expect(page.getByRole('navigation',{name:'지원 분류'}).getByRole('link')).toHaveCount(10);
  for(const category of categories){
    const filtered=await get('opportunities?category='+category);
    for(const item of filtered.items)expect(item.category).toBe(category);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:`artifacts/ui/codex-03-support-${width}.png`});
  await page.getByRole('link',{name:/교육비 지원 문의/}).click();await expect(page.getByText('내 학년도 신청할 수 있나요?')).toBeVisible();
  await page.getByText('검색 목록').click();await page.getByLabel('공고 검색').fill('디지털');await page.getByRole('button',{name:'검색',exact:true}).click();
  await expect(page.locator('.notice')).toHaveCount(1);
  await page.getByRole('button',{name:/찜하기/}).click();await expect(page.getByRole('button',{name:/찜 해제/})).toBeVisible();
  await sign(student);await page.reload();await expect(page.getByRole('button',{name:/찜 해제/})).toBeVisible();
  await page.getByRole('link',{name:/디지털 진로/}).click();await expect(page.getByText('원문 열기 · 가상 링크 비활성')).toBeVisible();
  await expect(page.locator('a[href*="example.invalid"]')).toHaveCount(0);
  const id=new URL(page.url()).pathname.split('/').at(-1)!;
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:`artifacts/ui/codex-03-detail-${width}.png`});
  await page.getByLabel('활동 날짜').fill('2027-01-03');await page.getByLabel('로드맵 단계').selectOption('3');
  await page.getByRole('button',{name:'일정·로드맵에 담기'}).click();await expect(page.getByText('활동을 저장했어요.')).toBeVisible();
  await page.locator('summary').click();await page.getByLabel('수정이 필요한 내용').fill('마감일 재확인 요청');await page.getByRole('button',{name:'수정 요청 보내기'}).click();await expect(page.getByText('담당자 검토를 요청했어요.')).toBeVisible();
  await page.getByRole('button',{name:/찜 해제/}).click();await expect(page.getByRole('button',{name:/찜하기/})).toBeVisible();
  expect((await get('opportunities?saved=1')).total).toBe(0);
  const activity=(await get('tasks')).items[0];expect(activity).toMatchObject({day:'2027-01-03',stage:3,source_opportunity_id:id});
  for(const path of ['study','roadmap']){
    await page.goto('/'+path);await page.getByRole('link',{name:/경험 쌓기.*디지털 진로 장학금/}).click();await expect(page).toHaveURL(new RegExp(id));
  }
  await sign('O');expect((await get('data_error_reports')).items[0]).toMatchObject({target_id:id,status:'open'});
  expect((await (await reimport()).json()).data).toMatchObject({added:0,duplicates:6,errors:0});
  await sign(student);await page.goto('/help');await expect(page.getByText(/해당 지역에서 확인된 센터/)).toBeVisible();
});