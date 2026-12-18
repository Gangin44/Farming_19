import {test,expect,type Page} from '@playwright/test';
import {studentMenu} from '../../src/lib/navigation';

const button=(p:Page,name:string)=>p.getByRole('button',{name,exact:true});
const account=async(p:Page)=>(await (await p.request.get('/api/me')).json()).data;
const fit=async(p:Page)=>expect(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&Array.from(document.querySelectorAll('button,input,a')).every(e=>e.getBoundingClientRect().right<=innerWidth+1))).toBe(true);
const login=async(p:Page,email:string,pw:string)=>{
  await p.goto('/login');await p.getByLabel('이메일').fill(email);await p.getByLabel('비밀번호').fill(pw);await button(p,'로그인').click();
};
const credentials='Synthetic-02!';
for(const width of [375,1280])for(const role of ['student','mentor'])test(`02 ${width} ${role} 가입·인증·저장·재접속`,async({page,baseURL})=>{
  const child=role==='student',email=`${role}-${width}@example.invalid`;
  await page.setViewportSize({width,height:840});await page.goto('/');await fit(page);
  await expect(page.getByRole('img',{name:'노트북으로 진로를 탐색하는 학생'})).toBeVisible();
  await page.keyboard.press('Tab');await expect(page.getByRole('link',{name:'로그인'})).toBeFocused();
  expect(await page.evaluate(()=>getComputedStyle(document.activeElement!).outlineWidth)).toBe('3px');
  await page.keyboard.press('Tab');await page.keyboard.press('Enter');
  await page.getByRole('link',{name:'회원가입'}).click();
  await button(page,'동의하고 다음으로').click();await expect(page.locator('form').getByRole('alert')).toBeVisible();
  await page.getByLabel('가입 유형').selectOption(role);await page.getByRole('checkbox').check();
  await page.getByLabel('이메일').fill(email);await page.getByLabel('비밀번호').fill(credentials);await fit(page);
  if(child)await page.screenshot({path:`artifacts/ui/codex-02-signup-${width}.png`,fullPage:true});
  await button(page,'동의하고 다음으로').click();
  const code=await page.locator('code').innerText();
  expect((await account(page)).age_band).toBe('unknown');
  await page.getByLabel('가상 생년월일').fill(child?'2016-01-02':'2006-01-01');
  await button(page,'인증 취소').click();expect((await account(page)).method).toBeNull();
  await button(page,'인증 다시 시도').click();
  if(child){
    await expect(page.getByText('각 목적에 법정대리인 동의가 필요해요.')).toBeVisible();
    expect((await account(page)).allowed).toEqual([]);
    expect((await page.request.patch('/api/me',{headers:{Origin:baseURL!},data:{goal:'미확인'}})).status()).toBe(403);
    await button(page,'모의 법정대리인 동의').click();await expect(page.getByLabel('학년')).toBeVisible();
    expect((await account(page)).allowed).toEqual(['profile']);
    for(const [label,value] of Object.entries({학년:'중1',지역:'서울',관심:'공학',성취도:'기초',목표:'우주 과학자',지원:'도서'}))await page.getByLabel(label).fill(value);
  }else{
    for(const [label,value] of Object.entries({전공:'수학',과목:'기하',경험:'지도 활동',소개:'반가워요'}))await page.getByLabel(label).fill(value);
    await page.getByLabel('수업 방식').selectOption('대면');await page.getByRole('checkbox',{name:'월'}).check();
    await page.getByLabel('월요일 시작').fill('15:30');
  }
  await fit(page);await button(page,'가입 완료').click();await page.getByRole('link',{name:'홈으로'}).click();
  await expect(page).toHaveURL(child?/\/home$/:/\/mentor$/);await fit(page);
  if(child){
    await expect(page.getByRole('link',{name:'알림',exact:true})).toBeVisible();
    await expect(page.getByRole('navigation',{name:'학생 메뉴'}).getByRole('link')).toHaveCount(5);
    await page.screenshot({path:`artifacts/ui/codex-02-home-${width}.png`});
    const action=page.getByRole('link',{name:'멘토 신청 안내'});
    await action.scrollIntoViewIfNeeded();await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));
    await action.click({trial:true});expect((await action.boundingBox())!.y).toBeLessThan(840-64);
    await page.getByRole('link',{name:'공지와 알림 확인'}).click({trial:true});
    await expect(page.locator('.goal').getByText('우주 과학자',{exact:true})).toBeVisible();
    await expect(page.locator('.row[href="/analysis"]')).toContainText('우주 과학자 · 공학 · 기초');
  }else await expect(page.getByRole('navigation',{name:'업무 메뉴'})).toBeVisible();
  await page.goto('/me');await fit(page);
  const field=page.getByLabel(child?'직업 목표':'전공');
  await field.fill('수정된 정보');
  if(child){
    await page.route('**/api/me',r=>r.abort(),{times:1});await button(page,'정보 저장').click();
    await expect(page.locator('form').getByRole('alert')).toContainText('연결');await expect(field).toHaveValue('수정된 정보');
    let release!:()=>void;const delay=new Promise<void>(r=>release=r);
    await page.route('**/api/me',async r=>{await delay;await r.continue()},{times:1});
    await button(page,'다시 시도').click();await expect(button(page,'처리 중…')).toBeDisabled();release();
  }else await button(page,'정보 저장').click();
  await expect(page.getByText('정보를 저장했어요.')).toBeVisible();
  await button(page,'로그아웃').click();await page.waitForURL('**/login');await page.goBack();await expect(field).toHaveCount(0);
  await page.goto('/me');await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.get('/api/me')).status()).toBe(401);
  await login(page,email,credentials);await expect(page.getByRole('dialog')).toBeVisible();await button(page,'닫기').click();
  await expect(page.getByRole('dialog')).not.toBeVisible();await expect(page.locator('main')).toBeFocused();await page.goto('/me');await expect(field).toHaveValue('수정된 정보');
  if(child)await expect(page.locator('time')).toContainText('2030. 1. 2.');
  if(!child){
    await expect(page.getByLabel('수업 방식')).toHaveValue('대면');await expect(page.getByLabel('월요일 시작')).toHaveValue('15:30');
    expect((await account(page)).verification_status).toBe('pending');return;
  }
  await button(page,'동의 철회').click();await expect(field).toHaveCount(0);
  expect((await account(page)).history[0].revoked_at).toBeTruthy();await page.locator('summary').filter({hasText:'동의·철회 이력'}).click();await expect(page.getByText(/^철회 2030/)).toBeVisible();
  await button(page,'로그아웃').click();await page.waitForURL('**/login');
  await page.goto('/find-id');await page.getByLabel('복구 코드').fill(code);await button(page,'아이디 확인').click();await expect(page.getByText('로그인 아이디: '+email)).toBeVisible();
  await page.goto('/reset-password');await page.getByLabel('이메일').fill(email);await page.getByLabel('복구 코드').fill(code);await button(page,'재설정 요청').click();
  await page.getByLabel('새 비밀번호').fill(credentials+'new');await button(page,'새 비밀번호 저장').click();await expect(page.getByText('비밀번호를 변경했어요.')).toBeVisible();
  await login(page,email,credentials);await expect(page.locator('form').getByRole('alert')).toBeVisible();await login(page,email,credentials+'new');await expect(page.getByRole('dialog')).toBeVisible();
});

test('02 비밀번호 로그인만으로는 미인증·가상 SNS 차단',async({page,baseURL})=>{
  const headers={Origin:baseURL!},email='unverified@example.invalid';
  const result=await page.request.post('/api/auth/signup',{headers,data:{email,password:credentials,role:'student',terms:true,version:'v1'}});
  expect(result.status()).toBe(200);
  await page.request.post('/api/auth/logout',{headers,data:{}});
  await page.goto('/login');await button(page,'Google로 로그인').click();await expect(page.getByText(/SNS를 연결하지 않아요/)).toBeVisible();
  await login(page,email,credentials);await button(page,'닫기').click();
  expect(await account(page)).toMatchObject({method:null,age_band:'unknown',profile:null,allowed:[]});
  await page.goto('/me');await expect(page.getByText(/본인인증: 미확인/)).toBeVisible();
  expect((await page.request.post('/api/auth/verify_identity',{headers,data:{verification_method:'provider_live'}})).status()).toBe(400);
});

test('02 권한 분리와 전체 경로, 검증 변경 시 검색 제외',async({page,baseURL})=>{
  const headers={Origin:baseURL!};
  const post=(path:string,data:object)=>page.request.post('/api/'+path,{headers,data});
  expect((await post('auth/signup',{role:'admin',email:'admin@example.invalid',password:credentials,terms:true,version:'v1'})).status()).toBe(400);
  await post('demo/session',{account:'B'});
  await page.goto('/me');const all=page.getByRole('navigation',{name:'전체 메뉴'});await expect(all.getByRole('link')).toHaveCount(12);
  for(const [key,label] of Object.entries(studentMenu)){
    await expect(all.getByRole('link',{name:label,exact:true})).toHaveAttribute('href','/'+key);
    if(key==='me')continue;
    await page.goto('/'+key);await expect(page.getByRole('heading',{level:1})).toBeVisible();
    if(key!=='home'){
      if(key==='support')await expect(page.getByLabel('공고 검색')).toBeVisible();
      else if(key==='recommendations')await expect(button(page,'추천 직업')).toBeVisible();
      else if(key==='mentors')await expect(button(page,'멘토 찾기')).toBeVisible();
      else if(key==='lessons')await expect(page.getByRole('heading',{name:'수업 내역'})).toBeVisible();
      else if(key==='study')await expect(button(page,'목표 저장')).toBeVisible();
      else if(key==='reports')await expect(button(page,'AI 피드백과 재추천')).toBeVisible();
      else if(key==='analysis')await expect(page.getByText('과목별 성취도')).toBeVisible();
      else if(key==='roadmap')await expect(button(page,'기준과 변경 계획 비교')).toBeVisible();
      else if(key==='community')await expect(button(page,'커뮤니티 글쓰기')).toBeVisible();
      else if(key==='resumes')await expect(page.getByRole('heading',{name:'이력서 만들기'})).toBeVisible();
      else throw Error('메뉴 검증 누락 '+key);
      await page.getByRole('link',{name:'홈으로 돌아가기'}).click();await page.waitForURL('**/home');
    }
    await page.goto('/me');
  }
  await page.goto('/admin');await expect(page.getByRole('navigation',{name:'업무 메뉴'})).toHaveCount(0);
  expect((await page.request.get('/api/admin/members')).status()).toBe(404);
  await post('demo/session',{account:'O'});await page.goto('/admin');await expect(page.getByRole('navigation',{name:'업무 메뉴'}).getByRole('link')).toHaveCount(5);
  await post('demo/session',{account:'M'});
  const search=async()=> (await (await page.request.get('/api/mentors?day=월')).json()).data.items;
  expect(await search()).toHaveLength(1);
  const me=await account(page);expect(me.verification_status).toBe('verified');
  const result=await page.request.put('/api/me/mentor_profile',{headers,data:{...me.profile,experience:'변경 이력'}});
  expect((await result.json()).data.verification_status).toBe('pending');expect(await search()).toEqual([]);
});