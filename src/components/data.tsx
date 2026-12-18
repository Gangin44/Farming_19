'use client';
import {useCallback,useEffect,useState} from 'react';
import {api} from './ui';

export function useLoad<T>(path:string,body?:object,interval=0){
  const [state,set]=useState<{key:string;data?:T;error?:string}>();
  const [revision,refresh]=useState(0);
  const reload=useCallback(()=>refresh(n=>n+1),[]);
  const payload=JSON.stringify(body),key=path+' '+payload;
  useEffect(()=>{
    if(!path)return;
    let active=true,busy=false;
    const load=async()=>{
      if(!active||busy)return;
      busy=true;
      try{
        const data=await api<T>(path,payload?JSON.parse(payload):undefined);
        if(active)set({key,data});
      }catch(e){if(active)set({key,error:e instanceof Error?e.message:'불러오지 못했어요.'})}
      finally{busy=false}
    };
    void load();
    const timer=interval?setInterval(load,interval):undefined;
    return ()=>{active=false;clearInterval(timer)};
  },[key,path,payload,revision,interval]);
  const current=state?.key===key?state:undefined;
  return {data:current?.data,reload,status:!path?null:current?.error?<div role="alert"><p>{current.error}</p><button onClick={reload}>다시 불러오기</button></div>:!current?<p role="status">불러오는 중…</p>:null};
}
export const value=(f:FormData,k:string)=>String(f.get(k)??'').trim();
export const dateLabel=(day:string)=>new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',weekday:'short',timeZone:'Asia/Seoul'}).format(new Date(day));
