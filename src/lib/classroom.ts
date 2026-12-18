import {z} from 'zod';
export const message=z.string().trim().min(1).max(2000);
export function outside(body:string){
 const s=body.normalize('NFKC').toLowerCase().replace(/[\s()._+\-\u200b-\u200f]/gu,'');
 return /(?:0|82|공)1[016789]\d{7,8}|[\w가-힣]+@[\w가-힣]+|카톡|카카오톡|오픈채팅|인스타|텔레그램|https?:|kakao|instagram|연락처|전화번호|공일공/.test(s);
}
export function needsHelp(text:string){
 return /도와줘|도움이필요|죽고싶|자해|자살|위험해|폭력|학대|괴롭힘|사라지고싶/.test(text.normalize('NFKC').replace(/\s/g,''));
}
export const fileInfo=z.strictObject({mime:z.enum(['image/jpeg','image/png','application/pdf']),bytes:z.number().int().positive().max(10485760),assignment_id:z.uuid().optional()});
export const evaluation=z.strictObject({score:z.number().int().min(0).max(100),understanding:z.enum(['기초','이해','응용']),body:message});
export type Grade=z.infer<typeof evaluation>&{feedback_id:string;revision:number;previous_score?:number};
export type Work={assignment_id:string;lesson_id:string;title:string;due_at:string;submission_id?:string;answer?:string;grade?:Grade;subject:string};
export type Chat={message_id:string;mine:boolean;body:string;created_at:string};
export type Material={file_id:string;mime:string;bytes:number;assignment_id?:string};
export type Lesson={lesson_id:string;status:string;subject:string;lesson_type:string;messages:Chat[];notes:{body:string;created_at:string}[];assignments:Work[];files:Material[];journal:{body:string;day:string;minutes:number}[]};
export type Score={feedback_id:string;score:number;subject:string;body:string;understanding:string;day:string;revision:number;lesson_id:string};
export type Flag={reported?:string;resolution?:string;restriction?:string;center_id?:string;flag_id:string;purpose:'safety'|'help';reason:string;created_at:string;status:string;lesson_id?:string;post_id?:string;comment_id?:string};
export type Video={demo:boolean;url?:string;token?:string;recording:false};
export function nextWork(x:Score){
 return x.subject+' '+(x.score<60||x.understanding==='기초'?'기본 개념을 복습하고 틀린 문제를 다시 풀기':x.score<80||x.understanding==='이해'?'유사 문제를 풀고 풀이 비교하기':'응용 문제의 풀이를 직접 설명하기');
}
