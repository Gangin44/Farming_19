import {z} from 'zod';

export const uuid=z.uuid();
export const role=z.enum(['student','mentor','admin']);
export const actor=z.strictObject({user_id:uuid,role});
export type Actor=z.infer<typeof actor>;
export const accounts=z.enum(['A','B','M','N','O']);
export const action=z.enum(['accept','approve','reject','cancel','complete']);
export type Action=z.infer<typeof action>;
export const edit=z.strictObject({goal:z.string().trim().min(1).max(200)});
export const errors={
  invalid_input:[400,'입력을 확인하세요.'], unauthenticated:[401,'로그인이 필요합니다.'],
  forbidden:[403,'권한이 없습니다.'], not_found:[404,'찾을 수 없습니다.'],
  duplicate:[409,'이미 등록되었습니다.'], time_conflict:[409,'이미 예약된 시간입니다.'],
  invalid_state:[409,'현재 상태에서 변경할 수 없습니다.'], rate_limited:[429,'잠시 후 다시 시도하세요.'],
  unavailable:[503,'설정 또는 서비스 상태를 확인하세요.']
} as const;
export class Failure extends Error {
  constructor(readonly code:keyof typeof errors,message:string=errors[code][1]){super(message)}
}
export function koreaTime(utc:string){
  return new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'}).format(new Date(z.iso.datetime({offset:true}).parse(utc)));
}
