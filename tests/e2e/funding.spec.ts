import {test,expect} from '@playwright/test';

test('미심사 참고 자료 · 목록/상세 출처와 읽기 전용 표시 (응답 모의)',async({page,baseURL})=>{
  const id='10000000-0000-4000-8000-000000000123';
  const source={provider:'한국장학재단',dataset_id:'15116988',source_mode:'file',external_id:'fixture',
    source_updated_on:'2026-01-01',collected_on:'2026-01-02',version:'1',source_url:'https://www.data.go.kr/data/15116988/fileData.do'};
  const item={...source,title:'가상 장학 이력',category:'장학',opportunity_id:id,review:true,referenceOnly:true,
    candidate:false,saved:false,status:'미심사 · 확인 필요',questions:[],sources:[source]};
  await page.request.post('/api/demo/session',{headers:{Origin:baseURL!},data:{account:'A'}});
  await page.route('**/api/opportunities**',route=>route.fulfill({json:{data:route.request().url().includes(id)?item:
    {items:[item],total:1,verified:0,references:1,next_cursor:null}}}));
  await page.goto('/support');
  await expect(page.getByText(/검증 완료 공고 0건/)).toBeVisible();
  await page.getByRole('link',{name:/가상 장학 이력/}).click();
  await expect(page.getByText(/한국장학재단 · 기준일 2026-01-01/)).toBeVisible();
  await expect(page.getByText('미심사 참고 자료 · 확인 필요')).toBeVisible();
  await expect(page.getByRole('button',{name:/찜하기|일정·로드맵에 담기/})).toHaveCount(0);
  await expect(page.getByRole('link',{name:/공식 접수처 열기/})).toHaveCount(0);
});