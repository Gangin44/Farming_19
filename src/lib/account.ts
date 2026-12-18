import {z} from 'zod';
import type {Actor} from './contracts';

export const publicRole=z.enum(['student','mentor']);
export const email=z.string().trim().toLowerCase().pipe(z.email().max(254));
export const password=z.string().min(10).max(100);
export const credentials=z.strictObject({email,password});
export const signup=credentials.extend({role:publicRole,terms:z.literal(true),version:z.literal('v1')});
export const days=['월','화','수','목','금','토','일'] as const;
const text=z.string().trim().min(1).max(200);
export const student=z.strictObject({grade:text,region:text,interests:text,achievement:text,goal:text,needs:z.string().trim().max(200)});
export const mentor=z.strictObject({major:text,subjects:text,experience:text,intro:text,style:z.enum(['온라인','대면','온라인·대면']),
  slots:z.array(z.strictObject({day:z.enum(days),start:z.iso.time({precision:-1}),end:z.iso.time({precision:-1})}).refine(s=>s.start<s.end)).min(1).max(7).refine(a=>new Set(a.map(s=>s.day)).size===a.length)});
export const scope=z.enum(['profile','lesson','share_goal']);
export const consent=z.strictObject({purpose:scope,version:z.literal('v1')});
export type Purpose=z.infer<typeof scope>;
export type Profile=z.infer<typeof student>|z.infer<typeof mentor>;
export type Method='demo_mock'|'provider_test'|'provider_live'|'admin_verified';
export type Band='under14'|'14plus'|'unknown';
export type Entry={purpose:Purpose,created_at:string,revoked_at:string|null,guardian_verified_at:string|null,version:string};
export type Account=Actor & {previewMock?:true,profile:Profile|null,verification_status:'verified'|'pending'|'rejected'|null,age_band:Band,age_recheck_at:string|null,method:Method|null,history:Entry[],allowed:Purpose[]};
export const home=(role:Actor['role'])=>role==='student'?'/home':`/${role}`;

export function ageCheck(birth:string,now:Date){
  const today=new Date(+now+9*3600000).toISOString().slice(0,10);
  if(!z.iso.date().safeParse(birth).success||birth>today||birth<'1900-01-01')return {age_band:'unknown' as const,age_recheck_at:null};
  const birthday=Date.parse(`${Number(birth.slice(0,4))+14}${birth.slice(4)}T00:00:00+09:00`);
  const age_band:Band=+now<birthday?'under14':'14plus';
  return {age_band,age_recheck_at:new Date(Math.min(+now+365*86400000,age_band==='under14'?birthday:Infinity)).toISOString()};
}
export function permissions(band:Band,expiration:string|null,history:Entry[],now:Date){
  if(band==='unknown'||!expiration||!(Date.parse(expiration)>+now))return [];
  return history.filter(c=>c.version==='v1'&&!c.revoked_at&&Date.parse(c.created_at)<=+now&&(band==='14plus'||(c.guardian_verified_at&&Date.parse(c.guardian_verified_at)>=Date.parse(c.created_at)&&Date.parse(c.guardian_verified_at)<=+now))).map(c=>c.purpose);
}
type Participant={method:Method|null,allowed:Purpose[],invited:boolean};
export function canJoin(environment:'production'|'demo'|'test_only',isolated:boolean,approved:boolean,verified:boolean,blocked:boolean,a:Participant,b:Participant){
  const method={production:'provider_live',demo:'demo_mock',test_only:'provider_test'}[environment];
  return approved&&verified&&!blocked&&[a,b].every(p=>p.allowed.includes('lesson')&&p.method===method&&(environment!=='test_only'||(isolated&&p.invited)));
}
