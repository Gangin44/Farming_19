import {z} from 'zod';
import {message,outside} from './classroom';
export const boards=['질문·답변','정보 공유','멘토링'] as const;
export const heading=z.string().trim().min(1).max(100);
export const post=z.strictObject({board:z.enum(boards),title:heading.refine(v=>!outside(v)),body:message.refine(v=>!outside(v))});
export const settings=z.strictObject({lessons:z.boolean(),community:z.boolean(),support:z.boolean()});
export const defaultPrefs={lessons:true,community:true,support:true};
export const kinds=['과외','상담','교육봉사'] as const;
export type Pref=z.infer<typeof settings>;
export type Reply={comment_id:string;alias:string;body:string;mine:boolean};
export type Thread=z.infer<typeof post>&{post_id:string;alias:string;created_at:string;mine:boolean;reactions:number;reacted:boolean;comments:Reply[]};
export type Ticket={ticket_id:string;body:string;answer?:string;created_at:string};
export type Statement={payment_id:string;amount:number;created_at:string};
export type CV={resume_id:string;title:string;created_at:string;items:string[]};
export type Option={id:string;label:string};
export type Activity={activity_id:string;lesson_id:string;subject:string;lesson_type:string;kind:string;minutes:number;starts_at:string;certified_at?:string;amount?:number;history:{amount:number;previous_amount?:number;created_at:string}[]};
export function popular(items:Thread[]){
 return items.filter(p=>p.reactions>0).sort((a,b)=>b.reactions-a.reactions||Date.parse(b.created_at)-Date.parse(a.created_at)||a.post_id.localeCompare(b.post_id)).slice(0,3);
}
export function allowedAlert(p:Pref,kind:string){
 if(kind==='ticket'||kind==='flag'||kind==='notice')return true;
 if(kind.startsWith('support:'))return p.support;
 return ['comment','reaction'].includes(kind)?p.community:p.lessons;
}
export function displayable(s:string){
 return !outside(s)&&!/(상담|복지|수급|장학|소득|장애|한부모|가구|가정|생계|의료|주민|전화|주소|생년)/.test(s.replace(/\s/g,''));
}
