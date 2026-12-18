'use client';
import Link from 'next/link';
import {ChevronRight} from 'lucide-react';
import {createContext,useContext,useId,useRef,useState,type FormEvent,type ReactNode} from 'react';
const FormError=createContext({name:'',id:''});

export async function api<T=Record<string,string>>(route:string,body?:unknown,method=body===undefined?'GET':'POST'):Promise<T>{
  const res=await fetch('/api/'+route,{method,cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).catch(()=>null);
  if(!res)throw Error('연결이 끊겼어요. 인터넷 연결을 확인하고 다시 시도해 주세요.');
  const value=await res.json().catch(()=>null);
  if(!res.ok||!value)throw Error(value?.error?.message??'응답을 확인할 수 없어요.');
  return value.data;
}
export function useTask(){
  const lock=useRef(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function run(work:()=>Promise<void>){
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');
    try{await work()}catch(e){setError(e instanceof Error?e.message:'다시 시도해 주세요.')}
    finally{lock.current=false;setBusy(false)}
  }
  const status=busy?<p role="status">처리 중이에요…</p>:error?<p className="error" role="alert">{error}</p>:null;
  return {busy,error,run,status};
}
export function Form({submit,label,children}:{submit:(data:FormData)=>Promise<void>,label:string,children:ReactNode}){
  const task=useTask();
  const [invalid,setInvalid]=useState('');
  const errorId=useId();
  function send(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const form=e.currentTarget;
    const bad=form.querySelector<HTMLInputElement>(':invalid:not(fieldset)');
    if(bad){bad.focus();setInvalid(bad.name);return}
    setInvalid('');const data=new FormData(form);
    void task.run(()=>submit(data));
  }
  return <form onSubmit={send} noValidate aria-busy={task.busy}>
    <fieldset disabled={task.busy} className={invalid?'validate':''} onInput={()=>setInvalid('')} aria-describedby={invalid?errorId:undefined}><FormError.Provider value={{name:invalid,id:errorId}}>{children}</FormError.Provider>
      {invalid&&<p id={errorId} className="error" role="alert">표시된 항목의 값과 형식을 확인해 주세요.</p>}
      {task.status}<button className="primary" type="submit">{task.busy?'처리 중…':task.error?'다시 시도':label}</button>
    </fieldset>
  </form>;
}
export function Field({label,name,type='text',value,optional=false,auto}:{label:string,name:string,type?:string,value?:string,optional?:boolean,auto?:string}){
  const error=useContext(FormError);
  return <label>{label}<input name={name} type={type} defaultValue={value} autoComplete={auto} required={!optional} aria-invalid={error.name===name||undefined} aria-describedby={error.name===name?error.id:undefined} minLength={type==='password'?10:1} maxLength={type==='password'?100:200}/></label>;
}
export function Row({href,children}:{href:string,children:ReactNode}){
  return <Link className="row" href={href} prefetch={false}>{children}<ChevronRight aria-hidden size={20}/></Link>;
}
export function Empty({title,href,label}:{title:string,href:string,label:string}){
  return <div className="tint"><p>{title}</p><Row href={href}>{label}</Row></div>;
}
export function Mode({demo,published}:{demo:boolean;published?:boolean}){return demo?<small className="mode">{published?<><span>공개 자료 · 가상 계정</span> <span>모의 인증 · AI 미사용</span></>:'가상 자료 · 모의 인증 · AI 미사용'}</small>:null}