import 'server-only';
import {z} from 'zod';
import {Failure,uuid} from '@/lib/contracts';
import {message,outside} from '@/lib/classroom';
import {post,boards,heading,popular,settings,kinds,displayable,type Thread,type Option} from '@/lib/social';
import {readLearning} from './learning';
import type {Store} from './store';

export async function social(store:Store,request:Request,path:string[],body:unknown){
 const [name,id,part,sub]=path,role=store.me.role,method=request.method;
 const get=method==='GET',add=method==='POST',patch=method==='PATCH',put=method==='PUT',del=method==='DELETE';
 const call=(op:string,data:object={})=>store.rpc!('social_action',{cmd:{op,...data}});
 if(name==='alerts'&&get)return {items:await store.rpc!('lesson_action',{cmd:{op:'alerts'}}),prefs:await call('settings')};
 if(name==='posts'&&path.length<=3){
   const board=z.enum(boards).optional().parse(new URL(request.url).searchParams.get('board')||undefined);
   if(get&&!part){
     const items=await call('posts',{board,id:id&&uuid.parse(id)}) as Thread[];
     if(id&&!items.length)throw new Failure('not_found');
     return {items,popular:popular(items),total_reactions:items.reduce((n,x)=>n+x.reactions,0)};
   }
   if(!id&&add)return call('create',post.parse(body));
   const key=uuid.parse(id);
   if(!part&&patch)return call('edit',{id:key,...post.parse(body)});
   if(!part&&del)return call('remove',{id:key});
   if(part==='comments'&&add)return call('comment',{id:key,...z.strictObject({body:message.refine(v=>!outside(v))}).parse(body)});
   if(part==='reactions'&&(put||del))return call(put?'react':'undo',{id:key});
 }
 if(name==='flags'&&!id&&add){
   const info=z.strictObject({post_id:uuid.optional(),comment_id:uuid.optional(),reason:heading}).refine(v=>!!v.post_id!==!!v.comment_id).parse(body);
   return call('flag',info);
 }
 if(name==='settings'&&!id){
   if(get)return call('settings');
   if(put)return call('save',settings.parse(body));
 }
 if(name==='help'&&!id&&get)return {items:[
   ['수업에 들어갈 수 없어요','내 정보에서 본인인증과 상담·수업 동의를 확인하세요. 양쪽 확인과 운영자 승인이 필요해요.'],
   ['추천 결과를 바꾸려면','마이페이지에서 목표와 관심 분야를 바꾸고 맞춤 추천에서 다시 검색하세요.'],
   ['상담 중 도움이 필요해요','수업 화면의 도움 요청을 누르거나 아래에서 상담센터를 확인하세요. 위급할 때는 앱의 답변을 기다리지 마세요.'],
   ['기록 공개 범위','이력서는 본인에게만 보여요. 게시판에서는 이름이나 연락처를 공개하지 마세요.']
 ]};
 if(name==='resumes'&&role==='student'&&!part){
   const state=await readLearning(store);
   const options:Option[]=[
    ...state.logs.filter(x=>displayable(x.subject)).map(x=>({id:x.study_log_id,label:x.day+' · '+x.subject+' · '+(x.assessment?'평가':x.minutes+'분')+(x.score===null?'':' · '+x.score+'점')})),
    ...state.tasks.filter(x=>x.done&&!x.source_opportunity_id&&displayable(x.title)).map(x=>({id:x.task_id,label:x.day+' · '+x.title}))
   ];
   if(get&&id)return call('resume',{id:uuid.parse(id)});
   if(get)return {items:await call('resumes'),options};
   if(!id&&add){
    const data=z.strictObject({title:heading.refine(displayable),ids:z.array(uuid).min(1).max(60)}).parse(body);
    const items=options.filter(x=>data.ids.includes(x.id)).map(x=>x.label);
    if(items.length!==data.ids.length)throw new Failure('invalid_input');
    return call('compose',{title:data.title,items});
   }
 }
 if(name==='payment_history'&&get&&!part)return id?call('payment',{id:uuid.parse(id)}):{items:await call('payments')};
 if(name==='tickets'&&!part){
   if(get)return id?call('ticket',{id:uuid.parse(id)}):{items:await call('tickets')};
   if(add&&!id)return call('ask',z.strictObject({body:message}).parse(body));
 }
 if(role==='mentor'){
   if(name==='mentor_activities'){
    if(get&&!id)return {items:await call('activities')};
    if(add&&!id)return call('submit',z.strictObject({lesson_id:uuid,kind:z.enum(kinds)}).parse(body));
    if(get&&part==='certificate'&&!sub)return call('certificate',{id:uuid.parse(id)});
   }
   if(name==='me'&&id==='incentives'&&get&&!part)return {items:await call('incentives')};
 }
 if(name==='admin'&&role==='admin'){
   if(id==='flags'&&part&&!sub&&patch)return call('moderate',{id:uuid.parse(part),...z.strictObject({action:z.enum(['hide','restore','resolve'])}).parse(body)});
   if(id==='tickets'){
    if(get&&!part)return {items:await call('assigned')};
    if(patch&&part&&!sub)return call('answer',{id:uuid.parse(part),...z.strictObject({answer:message}).parse(body)});
   }
   if(id==='mentor_activities'){
    if(get&&!part)return {items:await call('queue')};
    if(patch&&part&&!sub)return call('certify',{id:uuid.parse(part)});
    if(put&&part&&sub==='incentive')return call('pay',{id:uuid.parse(part),...z.strictObject({amount:z.number().int().min(0).max(999999999)}).parse(body)});
   }
 }
 throw new Failure('not_found');
}
