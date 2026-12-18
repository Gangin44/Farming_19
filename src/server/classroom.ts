import 'server-only';
import {randomBytes,createHmac,timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import {evaluation,fileInfo,message,outside} from '@/lib/classroom';
import {Failure,uuid} from '@/lib/contracts';
import type {Store} from './store';
import type {LiveSettings,config} from './config';
import {client} from './live-auth';

type Settings=ReturnType<typeof config>;
const title=z.string().trim().min(1).max(150);
const demoSecret=randomBytes(32);
function signed(settings:Settings,lid:string,file:string,user:string,method:string,expires:number){
 const key=settings.mode==='demo'?demoSecret:process.env.LESSON_LINK_SECRET;
 if(!key||key.length<32)throw new Failure('unavailable');
 return createHmac('sha256',key).update(JSON.stringify([lid,file,user,method,expires])).digest('base64url');
}
function lk(){
 const url=process.env.LIVEKIT_URL,key=process.env.LIVEKIT_API_KEY,secret=process.env.LIVEKIT_API_SECRET;
 if(!url||!URL.canParse(url)||!key||!secret)throw new Failure('unavailable');
 const endpoint=new URL(url);
 if(endpoint.protocol!=='wss:'||endpoint.username||endpoint.password||endpoint.hash||endpoint.search)throw new Failure('unavailable');
 return {url,key,secret};
}
export async function closeRoom(settings:Settings,lid:unknown){
 if(!lid||settings.mode==='demo'||settings.previewMock)return true;
 try{
   const {url,key,secret}=lk();
   const {RoomServiceClient}=await import('livekit-server-sdk');
   const service=new RoomServiceClient(url.replace(/^wss:/,'https:'),key,secret);
   await service.deleteRoom('lesson-'+uuid.parse(lid));return true;
 }catch{return false}
}
async function stream(settings:LiveSettings,uid:string,lid:string|undefined,signal:AbortSignal){
 const db=await client(settings);
 const channel=db.channel('refresh-'+crypto.randomUUID());
 const encoder=new TextEncoder();
 let close=()=>{};
 const body=new ReadableStream({
  start(controller){
   let stopped=false;
   const notify=()=>{if(!stopped)controller.enqueue(encoder.encode('data: refresh\n\n'))};
   channel.on('postgres_changes',{event:'INSERT',schema:'public',table:'notifications',filter:'user_id=eq.'+uid},notify);
   if(lid)channel.on('postgres_changes',{event:'INSERT',schema:'public',table:'messages',filter:'lesson_id=eq.'+lid},notify);
   channel.subscribe();
   const timer=setTimeout(()=>close(),45000);
   close=()=>{if(stopped)return;stopped=true;clearTimeout(timer);void db.removeChannel(channel);try{controller.close()}catch{}};
   signal.addEventListener('abort',close,{once:true});
  },cancel(){close()}
 });
 return new Response(body,{headers:{'Content-Type':'text/event-stream','Cache-Control':'no-store, private','X-Accel-Buffering':'no'}});
}
async function bytes(req:Request){
 const reader=req.body?.getReader();
 if(!reader)throw new Failure('invalid_input');
 let size=0;
 const parts:Uint8Array[]=[];
 while(true){
  const chunk=await reader.read();
  if(chunk.done)break;
  size+=chunk.value.length;
  if(size>10485760){await reader.cancel();throw new Failure('invalid_input')}
  parts.push(chunk.value);
 }
 const content=Buffer.concat(parts),mime=req.headers.get('content-type');
 fileInfo.parse({bytes:size,mime});
 const sig=mime==='application/pdf'?'255044462d':mime==='image/png'?'89504e470d0a1a0a':'ffd8ff';
 if(content.subarray(0,sig.length/2).toString('hex')!==sig)throw new Failure('invalid_input');
 return {content,mime};
}
export async function classroom(store:Store,settings:Settings,req:Request,path:string[],body:unknown){
 const [resource,key,part,ref,tail]=path,{method}=req,uid=store.me.user_id;
 const get=method==='GET',post=method==='POST',admin=store.me.role==='admin';
 const lid=resource==='lessons'?uuid.parse(key):undefined;
 const call=(op:string,data:object={})=>store.rpc!('lesson_action',{cmd:{op,lid,...data}});
 if(resource==='events'&&get&&settings.mode==='live')return stream(settings,uid,undefined,req.signal);
 if(resource==='assignments'&&get&&!key)return {items:await call('work')};
 if(resource==='exams'&&!key&&store.me.role==='student'){
   if(get)return {items:await call('exams')};
   if(post)return call('exam',z.strictObject({title,day:z.iso.date()}).parse(body));
 }
 if(resource==='blocks'&&post&&!key){
   const {lesson_id}=z.strictObject({lesson_id:uuid}).parse(body);
   await call('block',{lid:lesson_id});
   return {blocked:true,room_closed:await closeRoom(settings,lesson_id)};
 }
 if(resource==='flags'&&post&&!key){
   const {lesson_id,reason,purpose}=z.strictObject({lesson_id:uuid,reason:title,purpose:z.enum(['help','safety'])}).parse(body);
   return call('flag',{lid:lesson_id,reason,purpose});
 }
 if(resource==='admin'&&key==='flags'&&admin){
   if(!part&&get)return {items:await call('flags')};
   if(post&&ref==='review'&&path.length===4)return {items:await call('review',{id:uuid.parse(part),...z.strictObject({reason_code:z.enum(['help','safety'])}).parse(body)})};
 }
 if(!lid||admin||path.length>5)throw new Failure('not_found');
 if(!part&&get)return call('read');
 if(part==='events'&&settings.mode==='live'&&get){await call('messages');return stream(settings,uid,lid,req.signal)}
 if(part==='presence'&&post&&!ref)return call('presence',z.strictObject({state:z.enum(['enter','leave'])}).parse(body));
 if(part==='token'&&post&&!ref){
   z.strictObject({}).parse(body);
   const ready=await call('token',{policy:settings.mode==='demo'?'demo':settings.policy}) as {ready:boolean};
   if(ready?.ready!==true)throw new Failure('forbidden');
   if(settings.mode==='demo'||settings.previewMock)return {demo:true,recording:false};
   const {url,key,secret}=lk();
   const {roomGrant}=await import('./room-grant');
   return {token:await roomGrant(lid,uid,ready.ready,key,secret),url,recording:false,demo:false};
 }
 if(part==='messages'&&!ref){
   if(get)return {items:await call('messages')};
   if(post){
     const c=z.strictObject({body:message,request_id:uuid.optional()}).parse(body);
     if(outside(c.body))throw new Failure('invalid_input','외부 연락처를 빼고 이어온 안에서 상담해 주세요.');
     return call('send',{body:c.body,request_id:c.request_id??crypto.randomUUID()});
   }
 }
 if(part==='files'){
   if(!tail&&((!ref&&post)||(ref&&get))){
     const item=await (post?call('file',fileInfo.parse(body)):call('link',{id:uuid.parse(ref)})) as {file_id:string};
     const expires=Date.now()+(post?120000:settings.mode==='demo'&&process.env.EEON_TEST_DB?1500:30000);
     const proof=signed(settings,lid,item.file_id,uid,post?'PUT':'GET',expires);
     return {file_id:item.file_id,expires,url:`/api/lessons/${lid}/files/${item.file_id}/content?expires=${expires}&proof=${proof}`};
   }
   if(tail==='content'&&(get||method==='PUT')){
     const id=uuid.parse(ref),p=new URL(req.url).searchParams,expires=Number(p.get('expires'));
     const proof=Buffer.from(p.get('proof')??''),expected=Buffer.from(signed(settings,lid,id,uid,method,expires));
     if(!Number.isSafeInteger(expires)||expires<=Date.now()||proof.length!==expected.length||!timingSafeEqual(proof,expected))throw new Failure('forbidden');
     const upload=get?undefined:await bytes(req);
     const item=await call(get?'download':'upload',{id,mime:upload?.mime,bytes:upload?.content.length,...(settings.mode==='demo'?{content:upload?.content}:{})}) as {mime:string;path:string;content:Uint8Array};
     let blob:Blob;
     if(settings.mode==='live'){
       const storage=(await client(settings)).storage.from('eeon-lessons');
       if(upload){
         if((await storage.upload(item.path,upload.content,{contentType:item.mime,upsert:false})).error)throw new Failure('unavailable');
         return {file_id:id};
       }
       const file=await storage.download(item.path);
       if(!file.data)throw new Failure('not_found');
       blob=file.data;
     }else{
       if(upload)return {file_id:id};
       blob=new Blob([Uint8Array.from(item.content)]);
     }
     return new Response(blob,{headers:{'Content-Type':item.mime,'X-Content-Type-Options':'nosniff','Content-Disposition':'attachment; filename="lesson.'+item.mime.split('/')[1]+'"','Cache-Control':'private, no-store'}});
   }
 }
 const mentor=store.me.role==='mentor';
 if(post&&part==='journal'&&!ref&&!mentor)return call('share',z.strictObject({id:uuid}).parse(body));
 if(post&&part==='notes'&&!ref&&mentor)return call('note',z.strictObject({body:message}).parse(body));
 if(post&&part==='assignments'){
   if(!ref&&mentor)return call('assign',z.strictObject({title,due_at:z.iso.datetime({offset:true})}).parse(body));
   if(tail==='submissions'&&!mentor)return call('submit',{id:uuid.parse(ref),...z.strictObject({body:message}).parse(body)});
 }
 if(part==='feedback'){
   if(get&&tail==='revisions')return {items:await call('revisions',{id:uuid.parse(ref)})};
   if(post&&mentor&&!ref)return call('grade',evaluation.extend({submission_id:uuid}).parse(body));
   if(method==='PATCH'&&mentor&&!tail)return call('grade',{id:uuid.parse(ref),...evaluation.extend({revision:z.number().int().positive()}).parse(body)});
 }
 throw new Failure('not_found');
}
