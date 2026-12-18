import { test, expect } from '@playwright/test';
test('모바일과 데스크톱 뷰 및 상태 API',async({page,request})=>{
 const r=await request.get('/api/health');
 expect(r.ok()).toBeTruthy();
 expect(await r.json()).toMatchObject({data:{status:'ok',service:'eeon',mode:'demo'}});
 for(const width of [375,1280]){
   await page.setViewportSize({width,height:840});
   await page.goto('/');
   await expect(page.getByRole('heading',{level:1}).first()).toBeVisible();
   await page.screenshot({path:`artifacts/ui/codex-02-start-${width}.png`});
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 }
});
