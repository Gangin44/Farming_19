import 'server-only';
import {z} from 'zod';
import {apply,available,rankMentor,type Candidate,type Match} from '@/lib/matching';
import {Failure,uuid} from '@/lib/contracts';
import {readLearning} from './learning';
import type {Store} from './store';
const review=z.strictObject({rating:z.number().int().min(1).max(5),comment:z.string().trim().min(1).max(500)});
export const publicReview=z.strictObject({comment:z.string().trim().min(2).max(150).refine(v=>!/[0-9@]|https?:|연락처|수급|가정환경|학생부/.test(v))});
export async function meetings(store:Store,req:Request,path:string[],body:unknown){
 const [name,id,action]=path,method=req.method,admin=store.me.role==='admin';
 const call=(op:string,data:object={})=>store.rpc!('meeting_action',{cmd:{op,...data}});
 if(name==='mentors'&&method==='GET'){
   if(id&&action==='reviews')return {items:await call('reviews',{id:uuid.parse(id)})};
   const params=new URL(req.url).searchParams;
   const subject=params.get('subject')?.trim(),lesson_type=params.get('lesson_type'),start=params.get('starts_at'),end=params.get('ends_at');
   const questions:string[]=[];
   if(!subject)questions.push('어떤 과목을 배울까요?');
   if(!lesson_type)questions.push('온라인과 대면 중 어떤 방식이 좋을까요?');
   if(!start||!end)questions.push('시작과 종료 시각을 알려 주세요.');
   if(lesson_type&&!['online','offline'].includes(lesson_type))throw new Failure('invalid_input');
   if(start&&end&&(!z.iso.datetime({offset:true}).safeParse(start).success||!z.iso.datetime({offset:true}).safeParse(end).success||!(Date.parse(start)<Date.parse(end))))throw new Failure('invalid_input');
   const a=await store.account.read(),p=a.profile&&'goal' in a.profile?a.profile:null;
   const style=p?(await readLearning(store)).record?.style??'':'';
   const candidates=await call('directory') as Candidate[];
   const items=candidates.filter(({mentor_id,profile:m})=>(!id||id===mentor_id)&&(!subject||m.subjects.split(',').some(v=>v.trim()===subject))&&
     (!lesson_type||m.style.includes(lesson_type==='online'?'온라인':'대면'))&&m.major.includes(params.get('major')??'')&&
     (!params.get('day')||m.slots.some(s=>s.day===params.get('day')))&&
     (!start||!end||available(m,{subject:subject||m.subjects.split(',')[0].trim(),starts_at:start,ends_at:end,lesson_type:lesson_type==='offline'||(!lesson_type&&m.style==='대면')?'offline':'online'})))
     .map(c=>({...c,...rankMentor(c.profile,p,style)})).sort((a,b)=>b.rank-a.rank||a.mentor_id.localeCompare(b.mentor_id));
   return {items,next_cursor:null,questions};
 }
 if(name==='matches'&&method==='POST'&&!id){
   if(store.me.role!=='student')throw new Failure('forbidden');
   return call('request',apply.parse(body));
 }
 if(method==='GET'&&['matches','calendar'].includes(name)&&!id){
   const all=await call('list') as Match[];
   if(name==='matches')return {items:all,next_cursor:null};
   const tasks=store.me.role==='student'?(await readLearning(store)).tasks:[];
   return {items:all.filter(m=>m.status==='approved'),tasks};
 }
 if(name==='admin'&&admin){
   if(id==='mentors'&&method==='GET')return {items:await call('pending')};
   if(id==='mentors'&&method==='PATCH')return call('verify',{id:uuid.parse(action),...z.strictObject({decision:z.enum(['verified','rejected'])}).parse(body)});
   if(id==='reviews'&&method==='GET')return {items:await call('moderation')};
   if(id==='reviews'&&method==='PATCH')return call('moderate',{id:uuid.parse(action),...publicReview.parse(body)});
 }
 if(name==='lessons'&&method==='PATCH'&&!action)return call('open',{id:uuid.parse(id),...z.strictObject({title:z.string().trim().min(1).max(120)}).parse(body)});
 if(name==='lessons'&&method==='POST'&&action==='reviews')return call('review',{id:uuid.parse(id),...review.parse(body)});
 throw new Failure('not_found');
}
