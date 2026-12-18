'use client';
import {useState} from 'react';
import {api,Field,Form,useTask} from '@/components/ui';
import {days,type Account,type Purpose} from '@/lib/account';
import {koreaTime} from '@/lib/contracts';

type Props={me:Account,update:(next:Account)=>void};
const fields={grade:'학년',region:'지역',interests:'관심 분야',achievement:'학업 성취도',goal:'직업 목표',needs:'지원 필요 (선택)'};
const teacher={major:'전공',subjects:'지도 과목',experience:'지도 경험',intro:'소개'};
const scopes={profile:'프로필 저장·이용',lesson:'상담·수업',share_goal:'담당 멘토에게 목표 공유'};
export function ProfileForm({me,update,joining=false}:Props&{joining?:boolean}){
  const [saved,setSaved]=useState(false);
  const p=me.profile,mentor=me.role==='mentor';
  const current=p&&'slots' in p?p:null;
  return <section><h2>{mentor?'멘토':'학생'} 정보</h2>
    {mentor&&<p>전공·지도 과목·경험을 바꾸면 다시 자격 심사를 받아요.</p>}
    <Form label={joining?'가입 완료':'정보 저장'} submit={async data=>{
      const body:Record<string,unknown>={};
      for(const key of Object.keys(mentor?teacher:fields))body[key]=data.get(key);
      if(mentor){
        body.style=data.get('style');
        const slots=days.filter(day=>data.has(day)).map(day=>({day,start:String(data.get(day+'start')),end:String(data.get(day+'end'))}));
        if(!slots.length||slots.some(s=>!s.start||s.start>=s.end))throw Error('요일을 고르고 시작 시각보다 늦은 종료 시각을 입력해 주세요.');
        body.slots=slots;
      }
      const next=await api<Account>(mentor?'me/mentor_profile':'me',body,mentor?'PUT':'PATCH');
      update(next);setSaved(true);
    }}>
      {Object.entries(mentor?teacher:fields).map(([name,label])=><Field key={name} label={label} name={name} optional={name==='needs'} value={p?String(Reflect.get(p,name)??''):''}/>)}
      {mentor&&<><label>수업 방식<select name="style" defaultValue={current?.style}>{['온라인','대면','온라인·대면'].map(s=><option key={s}>{s}</option>)}</select></label>
        <h2>요일별 가능 시간</h2><p>한국 시간 기준 · 가능한 요일을 선택해 주세요.</p>
        {days.map(day=>{const slot=current?.slots.find(s=>s.day===day);return <div key={day} className="slot">
          <label><input type="checkbox" name={day} defaultChecked={!!slot}/>{day}</label>
          <input type="time" name={day+'start'} aria-label={day+'요일 시작'} defaultValue={slot?.start??'16:00'}/>
          <input type="time" name={day+'end'} aria-label={day+'요일 종료'} defaultValue={slot?.end??'18:00'}/>
        </div>})}</>}
    </Form>{saved&&<p className="success" role="status">정보를 저장했어요.</p>}
  </section>;
}
declare global {interface Window {PortOne?:{requestIdentityVerification:(request:unknown)=>Promise<{code?:string}|undefined>}}}
export function Identity({me,update,demo,returned=false}:Props&{demo:boolean,returned?:boolean}){
  const [cancel,setCancel]=useState(false);
  const [renew,setRenew]=useState(false);
  const mock=demo||me.previewMock;
  const confirmed=me.previewMock&&me.method==='demo_mock';
  return <section><h2>{me.previewMock?'모의 본인인증':'휴대폰 본인인증'}</h2>
    {me.previewMock&&<p className="tint">시험 계정 전용입니다. 휴대폰 문자를 보내지 않으며 실제 신원이나 연령을 확인하지 않습니다.</p>}
    <p>본인인증: {me.method?({demo_mock:'모의 확인',provider_live:'실인증 확인',provider_test:'시험 채널 확인',admin_verified:'내부 검토만 완료'})[me.method]:'미확인'} · {me.age_band==='unknown'?'연령 확인 보류':me.age_band==='under14'?'만 14세 미만':'만 14세 이상'}</p>
    {me.age_recheck_at&&<p>재확인: <time dateTime={me.age_recheck_at}>{koreaTime(me.age_recheck_at)}</time></p>}
    {confirmed&&!me.allowed.includes('profile')&&<p role="status">{me.age_band==='under14'?'프로필 이용에는 법정대리인 동의가 필요합니다.':'아래 동의 관리에서 프로필 저장·이용에 동의하면 정보를 입력할 수 있어요.'}</p>}
    {confirmed&&!renew?<button type="button" onClick={()=>{setCancel(false);setRenew(true)}}>모의 인증 다시 하기</button>:
    <Form label={cancel?'인증 다시 시도':mock?'모의 인증 확인':returned?'인증 결과 확인':'휴대폰 인증 시작'} submit={async data=>{
      const retry=cancel;
      setCancel(false);
      if(mock)await api('auth/verify_identity',{...(me.previewMock?{action:'mock'}:{}),birth:data.get('birth')});
      else{
        if(!returned||retry){
          const request=await api('auth/verify_identity',{action:'start'});
          if(!window.PortOne)await new Promise<void>((resolve,reject)=>{
            const tag=document.createElement('script');tag.src='https://cdn.portone.io/v2/browser-sdk.js';tag.onload=()=>resolve();tag.onerror=()=>reject(Error('인증 창을 열지 못했어요.'));document.head.append(tag);
          });
          const answer=await window.PortOne?.requestIdentityVerification(request);
          if(!answer||answer.code){await api('auth/verify_identity',{action:'cancel'});setCancel(true);return}
        }
        try{await api('auth/verify_identity',{action:'finish'})}catch(e){setCancel(true);throw e}
        if(returned){location.replace('/me');return}
      }
      update(await api<Account>('me'));
      setRenew(false);
    }}>
      {mock&&<Field name="birth" label="가상 생년월일 (실제 정보 입력 금지)" type="date"/>}
      {cancel&&<p role="status">인증을 취소했어요. 확인 상태는 바뀌지 않았어요.</p>}
      <button type="button" onClick={()=>{setCancel(true);setRenew(false)}}>인증 취소</button>
    </Form>}
  </section>;
}
export function ConsentPanel({me,update,demo}:Props&{demo:boolean}){
  const task=useTask();
  function change(op:string,purpose:Purpose){void task.run(async()=>update(await api<Account>(op,{purpose,version:'v1'})))}
  return <section><h2>동의 관리</h2><p>목적별로 동의할 수 있어요. 탈퇴 시까지 보관하며 철회하면 해당 처리를 중지해요.</p>
    {me.age_band==='under14'&&<p className="badge">각 목적에 법정대리인 동의가 필요해요.</p>}
    {(Object.keys(scopes) as Purpose[]).map(p=>{
      const active=me.history.find(c=>c.purpose===p&&!c.revoked_at);
      return <div className="consent" key={p}><strong>{scopes[p]}</strong><span>{me.allowed.includes(p)?'이용 가능':'보류'}</span>
        <button disabled={task.busy} onClick={()=>change(active?'auth/withdraw_consent':'consents',p)}>{active?'동의 철회':'동의하기'}</button>
        {active&&me.age_band==='under14'&&!active.guardian_verified_at&&<button disabled={task.busy} onClick={()=>change('auth/verify_guardian',p)}>{demo?'모의 법정대리인 동의':'법정대리인 증빙 확인'}</button>}
      </div>;
    })}{task.status}
    <details><summary>동의·철회 이력</summary>{me.history.map((c,i)=><div className="entry" key={i}>{scopes[c.purpose]} · {c.version}<p>동의 {koreaTime(c.created_at)}</p>{c.guardian_verified_at&&<p>보호자 확인 {koreaTime(c.guardian_verified_at)}</p>}{c.revoked_at&&<p>철회 {koreaTime(c.revoked_at)}</p>}</div>)}</details>
  </section>;
}
