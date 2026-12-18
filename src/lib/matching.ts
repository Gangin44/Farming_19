import {z} from 'zod';
import {days,type Profile} from './account';
import {koreaDay} from './support';
export type Mentor=Extract<Profile,{major:string}>;
export type Candidate={mentor_id:string;profile:Mentor;rating:number|null;count:number;reason:string;rank:number};
export type Match={match_id:string;lesson_id:string|null;student_id:string;mentor_id:string;subject:string;lesson_type:string;request:string;starts_at:string;ends_at:string;status:string;title?:string;completed_at?:string;reviewed?:boolean};
export const statuses:Record<string,string>={requested:'멘토 응답 대기',accepted:'운영자 승인 대기',approved:'승인 완료',completed:'수업 완료',rejected:'거절',cancelled:'취소'};
export const apply=z.strictObject({mentor_id:z.uuid(),subject:z.string().trim().min(1).max(60),lesson_type:z.enum(['online','offline']),
 starts_at:z.iso.datetime({offset:true}).transform(v=>new Date(v).toISOString()),ends_at:z.iso.datetime({offset:true}).transform(v=>new Date(v).toISOString()),
 request:z.string().trim().min(1).max(500).optional()}).refine(d=>d.starts_at<d.ends_at);
export type Apply=z.infer<typeof apply>;
export function available(p:Mentor,input:Pick<Apply,'subject'|'starts_at'|'ends_at'|'lesson_type'>){
  const {subject,starts_at,ends_at,lesson_type}=input;
  if(!p.subjects.split(',').some(s=>s.trim()===subject)||!p.style.includes(lesson_type==='online'?'온라인':'대면'))return false;
  const start=new Date(starts_at),end=new Date(ends_at);
  if(!(end>start)||koreaDay(start)!==koreaDay(end))return false;
  const weekday=days[(new Date(+start+32400000).getUTCDay()+6)%7];
  const day=koreaDay(start);
  return p.slots.some(s=>s.day===weekday&&Date.parse(day+'T'+s.start+':00+09:00')<=+start&&Date.parse(day+'T'+s.end+':00+09:00')>=+end);
}
export function rankMentor(p:Mentor,student:Extract<Profile,{goal:string}>|null,style:string){
  const matches=(s:string,t?:string)=>!!t&&t.split(/[\s,·|]+/).some(k=>k&&s.includes(k));
  const combined=[p.major,p.intro,p.experience,p.subjects].join(' ');
  const criteria:[string,boolean][]=[
    ['전공과 관심 분야',matches(p.major,student?.interests)],['지도 경험',matches(p.experience,student?.interests)||matches(p.experience,student?.goal)],
    ['학습 수준',matches(combined,student?.achievement)],['학습 성향',matches(combined,style)],['진로 목표',matches(combined,student?.goal)]];
  const reasons=criteria.filter(([,v])=>v).map(([k])=>k);
  return {rank:reasons.length,reason:reasons.length?reasons.join(' · ')+' 일치':'과목과 가능 시간을 확인하세요.'};
}
