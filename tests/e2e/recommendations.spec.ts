import {test,expect} from '@playwright/test';

for(const width of [375,1280])test(`04 ${width} 추천·탭·근거·상담과 재시도`,async({page,baseURL})=>{
  const headers={Origin:baseURL!};
  const post=(path:string,data:object)=>page.request.post('/api/'+path,{headers,data});
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const fits=async()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.setViewportSize({width,height:840});
  expect((await post('recommendations',{})).status()).toBe(401);
  for(const account of ['O','N']){
    await post('demo/session',{account});
    expect((await post('recommendations',{})).status()).toBe(403);
    expect((await post('consultations',{topic:'진로',question:'학과'})).status()).toBe(403);
  }
  const student=width===375?'A':'B';
  await post('demo/session',{account:student});
  expect((await post('recommendations',{synthetic:true})).status()).toBe(400);
  const initial=await (await post('recommendations',{limit:1})).json();
  expect(initial.data).toMatchObject({fallback:true,total:2,next_cursor:'1',grade:10,region:'가상시 새봄구'});
  expect(initial.data.cases).toHaveLength(5);
  const next=await (await post('recommendations',{cursor:'1',limit:1})).json();
  expect(next.data.opportunities[0].id).not.toBe(initial.data.opportunities[0].id);
  expect(next.data.next_cursor).toBeNull();
  const profile=(await (await page.request.get('/api/me')).json()).data.profile;
  const update=(data:object)=>page.request.patch('/api/me',{headers,data});
  try{
    expect((await update({...profile,grade:'초1',region:'서울',goal:'글쓰기',interests:'글쓰기'})).status()).toBe(200);
    const changed=await (await post('recommendations',{preview:true})).json();
    expect(changed.data).toMatchObject({grade:1,region:'서울',total:0,opportunities:[]});
    expect(changed.data.groups[0].name).toBe('인문');
  }finally{expect((await update(profile)).status()).toBe(200)}
  await page.goto('/home');await page.getByRole('link',{name:'나의 진로 추천과 상담'}).click();
  await expect(button('추천 직업')).toHaveAttribute('aria-pressed','true');
  await expect(page.getByText('조건 검색 · AI 미사용')).toBeVisible();await fits();
  await page.screenshot({path:`artifacts/ui/codex-04-recommendations-${width}.png`});
  await button('추천 학과').focus();await page.keyboard.press('Enter');
  await expect(button('추천 학과')).toHaveAttribute('aria-pressed','true');
  await page.getByText('자세히 보기',{exact:true}).click();
  await expect(page.locator('.recChosen')).toContainText('기준 2026');
  await button('추천 진로경로').click();await button('추천 학과').click();
  await expect(page.locator('.recOptions button[aria-pressed=true]')).toHaveCount(1);
  const goal=page.getByLabel('직업 목표'),interests=page.getByLabel('관심 분야');
  if(width===375){
    await page.getByRole('link',{name:'목표 수정',exact:true}).click();
    await expect(goal).toBeFocused();
    await expect(goal).toBeInViewport();
  }
  const long='함께배우는긴한글목표'.repeat(15);
  await goal.fill(long);await interests.fill('글쓰기');
  const submitted:string[]=[];
  page.on('request',req=>{if(req.url().endsWith('/api/recommendations'))submitted.push(req.postDataJSON().request_id)});
  await page.route('**/api/recommendations',route=>route.abort(),{times:1});
  await button('추천 다시 받기').click();
  await expect(page.locator('form').getByRole('alert')).toContainText('연결');await expect(goal).toHaveValue(long);
  await button('다시 시도').click();await expect(page.locator('.recLead')).toContainText(long);await fits();
  await expect(page.locator('.recTabs')).toHaveCount(1);
  expect(submitted).toHaveLength(2);expect(submitted[0]).toBeTruthy();expect(submitted[1]).toBe(submitted[0]);
  await expect(page.locator('.groupItem').first()).toContainText('인문');
  await goal.fill('웹 개발');await interests.fill('코딩');await page.getByLabel('추가 질문').fill('웹 개발을 준비하려면?');
  await button('추천 다시 받기').click();
  await expect(page.locator('.groupItem').first()).toContainText('정보기술');
  await expect(page.locator('.answer')).toContainText('웹 개발');
  await page.getByText('5단계 계획 초안').click();await expect(page.locator('.answer ol li')).toHaveCount(5);
  await expect(page.locator('a[href*="example.invalid"]')).toHaveCount(0);
  await page.getByLabel('상담 주제').selectOption('학습');await page.getByLabel('추가 질문').fill('외계어');
  await button('추천 다시 받기').click();
  await expect(page.locator('.answer')).toContainText('선생님');await expect(page.locator('.answer ol li')).toHaveCount(0);
  await page.getByRole('link',{name:'홈으로 돌아가기'}).click({trial:true});await fits();
  // Exercise the generated rendering branch without enabling any real provider in the app.
  await page.route('**/api/consultations',async route=>{
    const original=await route.fetch();
    const json=await original.json();
    await route.fulfill({response:original,json:{...json,data:{...json.data,status:'generated',fallback:false}}});
  },{times:1});
  await page.getByLabel('상담 주제').selectOption('진로');await page.getByLabel('추가 질문').fill('웹 개발');
  await button('추천 다시 받기').click();
  const panel=page.locator('.answer');
  await expect(panel).toContainText('AI 생성');await expect(panel).toContainText('기준 2026');
  await expect(panel).toContainText('원문');await expect(panel).toContainText('지원 자격');
  await post('auth/withdraw_consent',{purpose:'profile',version:'v1'});
  expect((await post('recommendations',{})).status()).toBe(403);
  await page.reload();await expect(page.getByText(/프로필 동의를 확인해/)).toBeVisible();
  expect((await post('consents',{purpose:'profile',version:'v1'})).status()).toBe(200);
});
