import 'server-only';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {Failure} from '@/lib/contracts';

function signature(uid:string,token:string,expires:number,secret:string){
  return createHmac('sha256',secret).update(JSON.stringify(['eeon-recovery-v1',uid,token,expires])).digest('hex');
}
export function recoveryTicket(uid:string,token:string,secret:string|undefined,now=Date.now()){
  if(!secret||!uid||!token)throw new Failure('unavailable');
  const expires=now+600000;
  return expires+'.'+signature(uid,token,expires,secret);
}
export function validRecovery(value:string|undefined,uid:string,token:string,secret:string|undefined,now=Date.now()){
  if(!secret||!token||!uid||!value||!/^\d{13}\.[a-f0-9]{64}$/.test(value))return false;
  const [stamp,mac]=value.split('.'),expires=Number(stamp);
  return expires>now&&expires<=now+600000&&timingSafeEqual(Buffer.from(mac),Buffer.from(signature(uid,token,expires,secret)));
}
