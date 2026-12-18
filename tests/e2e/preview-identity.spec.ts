import {expect,test} from '@playwright/test';

// Exercise the Preview UI in a local demo browser. No production route or test login flag.
for(const width of [375,1280])test(`Preview 모의 인증과 목적별 동의 · ${width} (응답 모의)`,async({page,baseURL})=>{
  await page.setViewportSize({width,height:840});
  await page.request.post('/api/demo/session',{headers:{Origin:baseURL!},data:{account:'A'}});
  const {data:student}=await (await page.request.get('/api/me')).json();
  const pending={...student,previewMock:true,age_band:'unknown',age_recheck_at:null,method:null,history:[],allowed:[],profile:null};
  const done={...pending,method:'demo_mock',age_band:'14plus',age_recheck_at:'2030-01-08T00:00:00Z'};
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  let calls=0;
  await page.route('**/api/auth/withdraw_consent',r=>r.fulfill({json:{data:pending}}));
  await page.route('**/api/auth/verify_identity',r=>{
    expect(r.request().postDataJSON()).toEqual({action:'mock',birth:'2010-01-01'});
    calls++;
    return r.fulfill({json:{data:{verified:true,method:'demo_mock'}}});
  });
  await page.route('**/api/me',r=>r.fulfill({json:{data:done}}));
  await page.route('**/api/consents',r=>r.fulfill({json:{data:{...done,allowed:['profile'],history:student.history,profile:student.profile}}}));
  await page.goto('/me');
  const consent=page.locator('.consent').filter({hasText:'프로필 저장·이용'});
  await consent.getByRole('button',{name:'동의 철회'}).click();
  await expect(page.getByRole('heading',{name:'모의 본인인증'})).toBeVisible();
  await expect(page.getByText(/휴대폰 문자를 보내지/)).toBeVisible();
  await page.getByLabel('가상 생년월일').fill('2010-01-01');
  await button('인증 취소').click();
  await expect(page.getByText(/인증을 취소했어요/)).toBeVisible();
  expect(calls).toBe(0);
  await button('인증 다시 시도').click();
  await expect(button('모의 인증 다시 하기')).toBeVisible();
  expect(calls).toBe(1);
  await expect(page.getByLabel('직업 목표')).toHaveCount(0);
  await expect(page.getByText(/아래 동의 관리에서/)).toBeVisible();
  await consent.getByRole('button',{name:'동의하기'}).click();
  await expect(page.getByLabel('직업 목표')).toBeVisible();
  await button('모의 인증 다시 하기').click();
  await button('인증 취소').click();
  await expect(button('모의 인증 다시 하기')).toBeVisible();
  expect(calls).toBe(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
