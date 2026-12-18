'use client';
import Link from 'next/link';
import {useState} from 'react';
import {Compass,GraduationCap,Route} from 'lucide-react';
import {api,Field,Form,Mode,Row,useTask} from '@/components/ui';
import {home,type Account} from '@/lib/account';
import {ConsentPanel,Identity,ProfileForm} from './Profile';

type Props={page:string,demo:boolean,published?:boolean,enroll:boolean,reset:boolean,confirmed?:string,error:boolean};
function Intro(){return <><h1>이용 안내</h1>
  <div className="onboard"><Compass aria-hidden/><h2>진로 설정</h2><p>관심 분야와 희망 직업을 입력합니다.</p></div>
  <div className="onboard"><GraduationCap aria-hidden/><h2>멘토 찾기</h2><p>과목과 시간에 맞는 대학생 멘토에게 수업을 신청합니다.</p></div>
  <div className="onboard"><Route aria-hidden/><h2>학습 관리</h2><p>과제와 평가 결과를 보고 다음 계획을 조정합니다.</p></div>
  <Link href="/signup" className="primary">회원가입</Link><Row href="/login">이미 계정이 있어요 · 로그인</Row></>}
export function DemoSelect(){
  const task=useTask();
  return <section><h2>시연용 계정</h2><div className="choices">{['학생 A','학생 B','멘토 M','멘토 N','운영자 O'].map(name=><button key={name} disabled={task.busy} onClick={()=>task.run(async()=>{
    const actor=await api<Account>('demo/session',{account:name.slice(-1)});location.replace(home(actor.role)+'?welcome=1');
  })}>{name}</button>)}</div>{task.status}</section>;
}
function Recovery({value}:{value:string}){return value?<div className="tint"><strong>가상 계정 복구 코드</strong><p>아이디 찾기와 비밀번호 재설정에 필요해요. 지금 안전한 곳에 따로 보관해 주세요.</p><code>{value}</code></div>:null}
export function Auth({page,demo,published,enroll,reset,confirmed,error}:Props){
  const [me,setMe]=useState<Account|null>(null),[code,setCode]=useState(''),[mail,setMail]=useState(false),[found,setFound]=useState(confirmed??''),[done,setDone]=useState(false);
  const task=useTask();
  const signup=page==='signup',login=page==='login',find=page==='find-id';
  const progress=done?4:!me?1:me.allowed.includes('profile')?3:2;
  const title=signup?'회원가입':login?'로그인':find?'아이디 찾기':reset?'새 비밀번호 설정':'비밀번호 재설정';
  const submit=async(data:FormData)=>{
    const op=signup?enroll?'enroll':'signup':login?'login':find?'find_id':reset?'update_password':'reset_password';
    const input=Object.fromEntries(data);
    const reply=await api<{mail?:boolean,recovery?:string,role:Account['role'],email?:string,enroll?:boolean}>('auth/'+op,signup?{...input,terms:data.has('terms'),version:'v1'}:input);
    if(reply.mail){setMail(true);return}
    if(reply.enroll){location.replace('/signup?enroll=1');return}
    if(signup){setCode(reply.recovery??'');setMe(await api<Account>('me'));return}
    if(login){location.replace(home(reply.role)+'?welcome=1');return}
    if(find){setFound(reply.email??'');return}
    if(!reset){location.replace('/reset-password?new=1');return}
    setCode(reply.recovery??'');setDone(true);
  };
  return <main className={login?'narrow loginPage':'narrow'}><header><Link href="/" className="brand">이어온</Link></header>
    {page==='onboarding'?<Intro/>:<><Mode demo={demo} published={published}/><h1>{title}</h1>
    {signup&&<div className="steps" role="status" aria-live="polite"><span>{progress}/4 · {['약관 동의','본인인증','정보 입력','가입 완료'][progress-1]}</span>
      <div className="stepLine" aria-hidden>{[1,2,3,4].map(n=><span key={n} data-active={n<=progress}/>)}</div></div>}
    {error&&<p role="alert" className="error">인증이 취소되었거나 만료됐어요. 다시 시도해 주세요.</p>}
    {code&&<Recovery value={code}/>}
    {mail?<p role="status">가입 또는 복구가 가능한 이메일이면 안내가 도착해요. 같은 브라우저에서 메일의 링크를 열어 주세요.</p>:
      done?<><p className="success">{signup?'가입을 완료했어요.':'비밀번호를 변경했어요.'}</p><Link className="primary" href={me?home(me.role):'/login'}>{me?'홈으로':'다시 로그인'}</Link></>:
      found?<p className="success">로그인 아이디: {found}</p>:
      me?<>{progress===2?<><Identity me={me} update={setMe} demo={demo}/>{me.method&&<ConsentPanel me={me} update={setMe} demo={demo}/>}<Row href="/me">나중에 확인하기</Row></>:<ProfileForm me={me} joining update={next=>{setMe(next);setDone(true)}}/>}</>:
      <><Form label={signup?'동의하고 다음으로':login?'로그인':find?'아이디 확인':reset?'새 비밀번호 저장':'재설정 요청'} submit={submit}>
        {signup&&<><label>가입 유형<select name="role"><option value="student">학생</option><option value="mentor">대학생 멘토</option></select></label>
          <div className="tint"><h2>이용 약관 · 개인정보 동의 v1</h2><p>본인 계정으로만 이용하고 다른 사람의 기록을 공유하지 않아요. 자격 심사 전에는 멘토 활동을 할 수 없어요.</p>
            <p>계정 관리와 맞춤 학습을 위해 이메일, 연령 구간, 확인 이력, 입력한 프로필을 탈퇴 시까지 보관해요. 생년월일은 연령 확인 후 저장하지 않아요. 동의를 거절하거나 철회하면 프로필 이용이 제한돼요.</p>
            <label className="check"><input type="checkbox" name="terms" required/>약관과 프로필 수집·이용에 동의해요</label></div></>}
        {!enroll&&!reset&&(!find||!demo)&&<Field label="이메일 (로그인 ID)" name="email" type="email" auto="username"/>}
        {!enroll&&(signup||login||reset)&&<Field label={(reset?'새 ':'')+'비밀번호 (10자 이상)'} name="password" type="password" auto={login?'current-password':'new-password'}/>}
        {demo&&!signup&&!login&&!reset&&<Field label="가상 계정 복구 코드" name="code" auto="off"/>}
        {demo&&signup&&<p>가상의 이메일과 이곳에서만 쓸 비밀번호를 입력해 주세요.</p>}
      </Form>
      {login&&<><button disabled={task.busy} onClick={()=>task.run(async()=>{if(demo)throw Error('가상 환경에서는 SNS를 연결하지 않아요.');location.assign((await api('auth/oauth',{})).url)})}>Google로 로그인</button>{task.status}
        <div className="choices"><Link href="/find-id">아이디 찾기</Link><Link href="/reset-password">비밀번호 재설정</Link></div>
        <Row href="/signup">회원가입</Row>{demo&&<DemoSelect/>}</>}
      </>}
    {!login&&!done&&<Row href="/login">로그인으로 돌아가기</Row>}</>}
  </main>;
}