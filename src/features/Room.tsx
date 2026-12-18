'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import type {Room as Connection,Track} from 'livekit-client';
import {api,useTask} from '@/components/ui';
import type {Video} from '@/lib/classroom';

type Device='camera'|'microphone'|'screen';
const labels={camera:'카메라',microphone:'마이크',screen:'화면 공유'};
type Devices=Record<Device,boolean>;
const off:Devices={camera:false,microphone:false,screen:false};
export function Room({path,demo}:{path:string;demo:boolean}){
 const [joined,set]=useState(false),[devices,status]=useState(off),[error,problem]=useState('');
 const stage=useRef<HTMLDivElement>(null),live=useRef<Connection|null>(null),tracks=useRef(new Map<Device,MediaStream>());
 const epoch=useRef(0),task=useTask(),inside=useRef(false);
 const reportExit=useCallback(()=>{
   void fetch('/api/'+path+'/presence',{method:'POST',headers:{'Content-Type':'application/json'},
     body:JSON.stringify({state:'leave'}),keepalive:true,credentials:'same-origin'}).catch(()=>{});
 },[path]);
 const stop=useCallback(()=>{
   epoch.current++;
   if(inside.current){inside.current=false;reportExit()}
   void live.current?.disconnect();live.current=null;
   for(const stream of tracks.current.values())stream.getTracks().forEach(t=>t.stop());
   tracks.current.clear();stage.current?.replaceChildren();
 },[reportExit]);
 const leave=useCallback(()=>{stop();set(false);status(off)},[stop]);
 useEffect(()=>{
   const hide=()=>leave();
   window.addEventListener('pagehide',hide);
   return ()=>{window.removeEventListener('pagehide',hide);stop()};
 },[leave,stop]);
 async function join(){
   problem('');
   const n=++epoch.current;
   const v=await api<Video>(path+'/token',{});
   if(demo!==v.demo)throw Error('입장 환경을 다시 확인하세요.');
   if(!v.demo){
     if(!v.url||!v.token)throw Error('수업실 설정이 필요합니다.');
     const {Room,RoomEvent}=await import('livekit-client');
     if(n!==epoch.current)return;
     const room=new Room();live.current=room;
     const attach=(t:Track,local=false)=>{
       if(local&&t.kind==='audio')return;
       const el=t.attach();el.muted=local;el.autoplay=true;
       if(el instanceof HTMLVideoElement)el.playsInline=true;
       stage.current?.append(el);
     };
     const detach=(t:Track)=>t.detach().forEach(el=>el.remove());
     room.on(RoomEvent.TrackSubscribed,t=>attach(t)).on(RoomEvent.TrackUnsubscribed,detach)
       .on(RoomEvent.LocalTrackPublished,p=>{if(p.track)attach(p.track,true)})
       .on(RoomEvent.LocalTrackUnpublished,p=>{if(p.track)detach(p.track);status({camera:room.localParticipant.isCameraEnabled,microphone:room.localParticipant.isMicrophoneEnabled,screen:room.localParticipant.isScreenShareEnabled})})
       .on(RoomEvent.Disconnected,()=>{if(n===epoch.current){leave();problem('연결이 종료됐어요. 다시 입장할 수 있어요.')}});
     try{await room.connect(v.url,v.token);await room.startAudio()}catch{leave();throw Error('연결할 수 없어요. 네트워크와 기기 권한을 확인하세요.')}
     if(n!==epoch.current){void room.disconnect();return}
   }
   if(n===epoch.current)try{await api(path+'/presence',{state:'enter'});if(n===epoch.current){inside.current=true;set(true)}else reportExit()}catch{leave();throw Error('수업 상태를 다시 확인하세요.')}
 }
 async function toggle(kind:Device){
   const n=epoch.current,enable=!devices[kind];problem('');
   try{
    if(demo){
     const clear=()=>{tracks.current.get(kind)?.getTracks().forEach(t=>t.stop());tracks.current.delete(kind);stage.current?.querySelector('[data-device="'+kind+'"]')?.remove()};
     clear();
     if(enable){
       const stream=kind==='screen'?await navigator.mediaDevices.getDisplayMedia({video:true,audio:false}):await navigator.mediaDevices.getUserMedia({video:kind==='camera',audio:kind==='microphone'});
       if(epoch.current!==n){stream.getTracks().forEach(t=>t.stop());return}
       tracks.current.set(kind,stream);
       stream.getTracks().forEach(t=>t.onended=()=>{if(tracks.current.get(kind)===stream){clear();status(s=>({...s,[kind]:false}))}});
       if(kind!=='microphone'){
         const video=document.createElement('video');video.autoplay=true;video.muted=true;video.playsInline=true;
         video.srcObject=stream;video.dataset.device=kind;stage.current?.append(video);
       }
     }
    }else{
     const local=live.current?.localParticipant;if(!local)return;
     if(kind==='microphone')await local.setMicrophoneEnabled(enable);
     if(kind==='camera')await local.setCameraEnabled(enable);
     if(kind==='screen')await local.setScreenShareEnabled(enable,{audio:false});
    }
    if(n===epoch.current)status(s=>({...s,[kind]:enable}));
   }catch{problem(labels[kind]+' 권한과 장치 연결을 확인한 뒤 다시 켜 주세요.')}
 }
 return <section aria-label="화상 수업">
  <p>{demo?'모의 수업 · 내 기기만 미리보기 · 외부 전송 없음':'화상 수업'} · 녹화 안 함</p>
  <div ref={stage} className="videoStage"/>
  {joined?<><div className="choices">{(Object.keys(labels) as Device[]).map(k=><button key={k} disabled={task.busy} aria-pressed={devices[k]} onClick={()=>task.run(()=>toggle(k))}>{labels[k]} {devices[k]?'끄기':'켜기'}</button>)}</div>
    {devices.screen&&<p role="status">{demo?'화면 미리보기 중':'화면 공유 중'}</p>}<button className="exit" onClick={leave}>수업 나가기</button></>:<button className="primary" onClick={()=>task.run(join)} disabled={task.busy}>{demo?'모의 수업 입장':'화상 수업 입장'}</button>}
  {task.status}{error&&<p role="alert">{error}</p>}
 </section>;
}
