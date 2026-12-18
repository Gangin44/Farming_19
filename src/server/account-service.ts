import 'server-only';
import {consent,mentor,student,type Account,type Profile,type Purpose} from '@/lib/account';
import {Failure} from '@/lib/contracts';

export interface AccountService {
  read():Promise<Account>;
  change(op:string,purpose:Purpose):Promise<void>;
  identify(input:unknown):Promise<unknown>;
  save(profile:Profile):Promise<void>;
  mentors():Promise<{mentor_id:string,profile:Profile}[]>;
}
export async function accountAction(service:AccountService,op:string,body:unknown,url:URL){
  if(op==='me')return service.read();
  if(op==='mentors'){
    const params=url.searchParams;
    const items=(await service.mentors()).filter(({profile:p})=>'major' in p&&p.subjects.includes(params.get('subject')??'')&&p.major.includes(params.get('major')??'')&&p.slots.some(s=>!params.has('day')||s.day===params.get('day')));
    return {items,next_cursor:null};
  }
  if(op==='verify_identity')return service.identify(body);
  if(['consents','withdraw_consent','verify_guardian'].includes(op)){
    await service.change(op,consent.parse(body).purpose);
  }else{
    const me=await service.read();
    if(!me.allowed.includes('profile')||me.role!==(op==='mentor_profile'?'mentor':'student')||!!body&&typeof body==='object'&&'role' in body)throw new Failure('forbidden');
    await service.save((me.role==='mentor'?mentor:student).parse(body));
  }
  return service.read();
}