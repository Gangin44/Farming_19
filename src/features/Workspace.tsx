'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {useSearchParams} from 'next/navigation';
import {Counsel} from './Counsel';
import {ArrowRight,Bell,BookOpen,BriefcaseBusiness,Compass,GraduationCap,House,MessagesSquare,UserRound,Users,Waypoints} from 'lucide-react';
import {Illustration} from '@/components/Illustration';
import {api,Mode,Row,useTask} from '@/components/ui';
import {steps} from '@/lib/support';
import {home,type Account} from '@/lib/account';
import {adminMenu,menus,mentorMenu,studentMenu} from '@/lib/navigation';
import {ConsentPanel,Identity,ProfileForm} from './Profile';
import {DemoSelect} from './Auth';
import {Personal,PaymentHistory} from './Personal';
import {Community} from './Community';
import {Classroom} from './Classroom';
import {Study} from './Study';
import {Admin} from './Admin';
import {MatchRows} from './Matching';
import {Learning,Today,Progress,Resources} from './Learning';
import {useLoad} from '@/components/data';
import type {Dashboard} from '@/server/learning';
import type {RecommendationResult} from '@/server/ai';
import {FundingPreview} from './Published';
import {Recommendations} from './Recommendations';
import {Support} from './Support';

const tabs=[['home','홈',House],['analysis','진로',Compass],['study','기록부',BookOpen],['community','커뮤니티',MessagesSquare],['me','마이',UserRound]] as const;
const categories=[['장학금',GraduationCap],['진로체험',Waypoints],['멘토링',Users],['대외활동',BriefcaseBusiness]] as const;
function Navigation({role,page}:Pick<Account,'role'>&{page:string}){
  if(role!=='student')return <nav className="worknav" aria-label="업무 메뉴">{Object.entries(role==='admin'?adminMenu:mentorMenu).map(([url,name])=><Link key={url} href={'/'+url} aria-current={page===url?'page':undefined}>{name}</Link>)}</nav>;
  const active=({recommendations:'analysis',mentors:'analysis',support:'analysis',lessons:'study',reports:'study',roadmap:'study',resumes:'me',settings:'me',help:'me',notifications:'home'} as Record<string,string>)[page]??page;
  return <nav className="tabs" aria-label="학생 메뉴">{tabs.map(([url,name,Icon])=><Link key={url} href={'/'+url} aria-current={active===url?'page':undefined}><Icon aria-hidden size={23}/>{name}</Link>)}</nav>;
}
function Home({me}:{me:Account}){
  const p=me.profile&&'goal' in me.profile?me.profile:null;
  const dash=useLoad<Dashboard>(p?'home':'');
  const rec=useLoad<RecommendationResult>(p?'recommendations':'',{preview:true});
  const recommendation=rec.data;
  const stats=dash.data?.progress;
  const plan=dash.data?.plan;
  const next=dash.data?.tasks.find(t=>!t.done&&t.day===dash.data?.today);
  const start=!p?{url:'/me',title:'프로필 작성하기'}:!plan&&!next?{url:'/recommendations?chat=1',title:'AI 상담 시작하기'}:
    next?{url:'/roadmap#task-'+next.task_id,title:'오늘 할 일 확인'}:{url:'/roadmap',title:'로드맵 이어보기'};
  const related=recommendation?.majors.filter(m=>m.score>0).slice(0,3)??[];
  return <div className="homegrid">
    <div className="homeMain">
      <h1>나의 학습</h1>
      <Link className="goal" href={start.url}>
        <div><span>{plan?'진행 중인 목표':'진로 목표'}</span><strong>{plan?.goal||p?.goal||'목표 설정'}</strong>
          <span>{!p?'관심 분야와 희망 직업을 알려주세요.':next?.title||(plan?plan.major||p.interests:p.interests+' 관련 전공이 궁금하다면')}</span>
          <span className="goalAction">{start.title} <ArrowRight size={16} aria-hidden/></span>
        </div><Illustration compact/>
      </Link>
      <section className="homePicks"><div className="sectionHead"><h2>맞춤 추천</h2>
        <Link href="/recommendations" aria-label="나의 진로 추천과 상담">전공과 대학 찾기 <ArrowRight size={16} aria-hidden/></Link></div>
        <div className="categories">{categories.map(([label,Icon])=><Link key={label} href={'/support?category='+(label==='장학금'?'장학':label)}><Icon size={24} strokeWidth={1.8} aria-hidden/>{label}</Link>)}</div>
      </section>
      <section className="homeRoad"><div className="sectionHead"><h2>진로 로드맵</h2><Link href="/roadmap">{plan?'계획 수정':'계획 세우기'}</Link></div>
        {dash.status}{dash.data?<Progress state={dash.data}/>:<Row href="/roadmap">진로 로드맵 보기</Row>}
        {stats&&stats.count>0&&<ol className="stageLabels">{steps.map((name,i)=><li key={name} aria-current={i+1===stats.stage?'step':undefined}>{name}</li>)}</ol>}
      </section>
      <section className="homeReview">
        <div className="sectionHead"><h2>{recommendation?.published?'관심 분야 분석':'AI 분석 요약'}</h2><Link href="/analysis">분석 보기</Link></div>
        {rec.status}
        {recommendation?.published&&related.length?<><p>{p?.interests} 관련 학과</p>
          <div className="relatedFields">{related.map(item=><Link key={item.id} href={'/recommendations?major='+encodeURIComponent(item.title)}>{item.title}<ArrowRight size={15} aria-hidden/></Link>)}</div></>:
          <><Row href="/analysis">{dash.data?.summary??'진로 목표'}</Row>{recommendation&&<p>{recommendation.answer}</p>}</>}
      </section>
      {dash.data&&recommendation&&(!recommendation.published||recommendation.content.some(i=>i.kind==='학습자료'))&&<Resources s={dash.data} rec={recommendation} short/>}
    </div>
    <aside className="homeAside">
      {dash.data?<Today state={dash.data}/>:<Row href="/study">오늘 할 일</Row>}
      {recommendation?.published&&<FundingPreview/>}
      <section className="homeQuick"><h2>바로가기</h2>
        {recommendation?.published&&<Row href="/recommendations?view=schools">대학 등록금 비교</Row>}
        <Row href="/support">지원정보 찾기</Row><Row href="/mentors">멘토 신청 안내</Row><Row href="/notifications">공지와 알림 확인</Row>
      </section>
    </aside>
  </div>;
}
function Welcome(){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const modal=ref.current;modal?.showModal();return ()=>modal?.close()},[]);
  return <dialog ref={ref} aria-labelledby="promo" onClose={()=>{history.replaceState(null,'',location.pathname);document.querySelector<HTMLElement>('main')?.focus()}}>
    <h2 id="promo">이어온에 오신 걸 환영해요</h2><p>내 정보와 동의 내역은 마이페이지에서 확인할 수 있습니다.</p><button className="primary" onClick={()=>ref.current?.close()}>닫기</button>
  </dialog>;
}
export function Workspace({page,initial,demo,published,welcome}:{page:string,initial:Account,demo:boolean,published?:boolean,welcome:boolean}){
  const [me,setMe]=useState(initial);
  const task=useTask();
  useEffect(()=>{
    const restore=(event:PageTransitionEvent)=>{if(event.persisted)location.reload()};
    const hide=()=>{document.body.style.visibility='hidden'};
    window.addEventListener('pageshow',restore);window.addEventListener('pagehide',hide);
    return ()=>{window.removeEventListener('pageshow',restore);window.removeEventListener('pagehide',hide)};
  },[]);
  const names:Record<string,string>=menus[me.role];
  const chatting=useSearchParams().get('chat')==='1'&&page==='recommendations'&&me.role==='student';
  const mine=page==='me'||page==='identity-return';
  return <div className={me.role==='student'?'shell studentShell':'shell workShell'}><header><Link className="brand" href={home(me.role)}>이어온</Link>
    <div className="headerTools">{me.previewMock?<small className="mode"><span>시험 계정</span><span>모의 인증</span></small>:<Mode demo={demo} published={published}/>}
    {me.role==='student'?<><Link className="talkLink" href="/recommendations?chat=1" aria-current={chatting?'page':undefined}>AI 상담</Link><Link className="bell" href="/notifications" aria-label="알림"><Bell aria-hidden/></Link></>:<Link href="/me">내 정보</Link>}</div></header>
    <Navigation role={me.role} page={page.split('/').length===2&&page.startsWith('support/')?'support':page}/>
    <main tabIndex={-1} data-page={chatting?'counsel':page}>
      {chatting?<Counsel me={me} demo={demo}/>:page==='home'?<Home me={me}/>:page==='support'||page.startsWith('support/')?<><h1>지원정보</h1><Support id={page.split('/')[1]}/></>:<><h1>{published&&page==='analysis'?'진로와 학습 분석':names[page]??'본인인증 결과'}</h1>
      {page==='community'?<Community mentor={me.role==='mentor'}/>:['resumes','settings','help','mentor/activities','notifications'].includes(page)?<Personal mentor={me.role==='mentor'} page={page} demo={demo}/>:['lessons','mentor/lessons','mentor/tasks'].includes(page)?<Classroom page={page} role={me.role} demo={demo||!!me.previewMock}/>:['study','reports'].includes(page)?<Study page={page} me={me}/>:me.role==='admin'&&!mine?<Admin page={page} demo={demo}/>:['mentors','mentor/requests'].includes(page)?<MatchRows role={me.role}/>:['analysis','roadmap','notifications'].includes(page)&&me.profile&&'goal' in me.profile?<Learning page={page} profile={me.profile}/>:page==='recommendations'?<Recommendations me={me}/>:mine?<>
        <button onClick={()=>task.run(async()=>{await api('auth/logout',{});location.replace('/login')})} disabled={task.busy}>로그아웃</button>{task.status}
        {me.role==='student'&&<section><h2>전체 메뉴</h2><nav className="all" aria-label="전체 메뉴">{Object.entries(studentMenu).map(([key,label])=><Row key={key} href={'/'+key}>{label}</Row>)}</nav><Row href="/settings">설정</Row><Row href="/help">문의·도움말</Row></section>}
        {me.role!=='admin'&&<>
          <section><h2>상담·과외 및 결제 내역</h2>
          <Row href={me.role==='mentor'?'/mentor/lessons':'/lessons'}>내 수업과 상담 이력</Row><PaymentHistory demo={demo}/>
          {me.role==='mentor'&&<><Row href="/community">커뮤니티</Row><Row href="/settings">보안·알림 설정</Row><Row href="/notifications">알림</Row><Row href="/help">문의·도움말</Row></>}</section>
          {me.verification_status&&<p className={me.verification_status==='verified'?'success':'badge'}>멘토 자격 · {({verified:'검증 완료',pending:'심사 대기 · 자격 정보 변경 시 재심사',rejected:'거절 · 자격 정보를 수정해 주세요'})[me.verification_status]}</p>}
          {me.allowed.includes('profile')?<ProfileForm me={me} update={setMe}/>:<p className="badge">본인인증과 동의 확인 전까지 프로필 이용을 보류해요.</p>}
          <Identity me={me} update={setMe} demo={demo} returned={page==='identity-return'}/>
          <ConsentPanel me={me} update={setMe} demo={demo}/>
        </>}
        {demo&&<DemoSelect/>}
      </>:page==='mentor'?<><Row href="/mentor/requests">신청 내역 관리</Row><MatchRows role={me.role} onlyLessons/><Row href="/me">멘토 프로필과 가능 시간</Row></>:<>
        <p>본인인증과 동의 상태를 확인하고 프로필을 완성해 주세요.</p><Row href="/me">내 정보 확인</Row><Row href={home(me.role)}>홈으로 돌아가기</Row>
      </>}</>}
    </main>{welcome&&<Welcome/>}</div>;
}
