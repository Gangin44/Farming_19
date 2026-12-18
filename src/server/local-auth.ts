import 'server-only';
import {cookies} from 'next/headers';
import {z} from 'zod';
import {credentials,signup,email,password} from '@/lib/account';
import {Failure} from '@/lib/contracts';
import {open,transaction} from './sqlite';
import {cookie,digest,session} from './demo';
import {secret,addConsent,passwordMatches,hash} from './local-account';

export async function localAuth(op:string,body:unknown){
  const jar=await cookies();
  const db=open();
  try{
    if(op==='logout'){
      db.prepare('delete from sessions where digest=?').run(digest(jar.get(cookie)?.value));
      jar.delete(cookie);jar.delete('eeon_reset');return {};
    }
    if(op==='signup'){
      const data=signup.parse(body);
      const recovery=secret(),user_id=crypto.randomUUID();
      const stored=hash(data.password);
      transaction(db,()=>{
        if(db.prepare('select 1 from accounts where email=?').get(data.email))throw new Failure('duplicate');
        db.prepare('insert into profiles values(?,null,?,0,null,0)').run(user_id,data.role);
        db.prepare('insert into accounts(user_id,email,password_hash,recovery_hash,verification_status) values(?,?,?,?,?)').run(user_id,data.email,stored,digest(recovery),data.role==='mentor'?'pending':null);
        addConsent(db,user_id,'profile');
      });
      return {...await session({user_id}),recovery};
    }
    if(op==='login'){
      const data=credentials.parse(body);
      const row=db.prepare('select user_id,password_hash from accounts where email=?').get(data.email);
      if(!row||!passwordMatches(data.password,String(row.password_hash)))throw new Failure('unauthenticated','이메일이나 비밀번호를 확인해 주세요.');
      return session({user_id:String(row.user_id)});
    }
    if(op==='find_id'||op==='reset_password'){
      const code=z.string().length(32);
      const input=(op==='find_id'?z.strictObject({code}):z.strictObject({code,email})).parse(body);
      const ticket=secret();
      const row=transaction(db,()=>{
        const account=db.prepare('select user_id,email from accounts where recovery_hash=?').get(digest(input.code));
        if(!account||('email' in input&&input.email!==account.email))throw new Failure('forbidden','복구 정보를 확인해 주세요.');
        if(op==='reset_password'){
          db.prepare('delete from recoveries where user_id=? or expires<=?').run(account.user_id,Date.now());
          db.prepare('insert into recoveries values(?,?,?)').run(digest(ticket),account.user_id,Date.now()+600000);
        }
        return account;
      });
      if(op==='find_id')return {email:row.email};
      jar.set('eeon_reset',ticket,{httpOnly:true,sameSite:'strict',path:'/',maxAge:600});return {ready:true};
    }
    if(op==='change_password'){
      const input=z.strictObject({current_password:password,password}).parse(body);
      const current=digest(jar.get(cookie)?.value);
      return transaction(db,()=>{
        const user=db.prepare('select user_id,password_hash from accounts join sessions using(user_id) where digest=? and expires>?').get(current,Date.now());
        if(!user?.password_hash||!passwordMatches(input.current_password,String(user.password_hash)))throw new Failure('forbidden','현재 비밀번호를 확인해 주세요.');
        db.prepare('update accounts set password_hash=? where user_id=?').run(hash(input.password),user.user_id);
        db.prepare('delete from sessions where user_id=? and digest<>?').run(user.user_id,current);
        db.prepare('delete from recoveries where user_id=?').run(user.user_id);
        return {changed:true};
      });
    }
    if(op==='update_password'){
      const data=z.strictObject({password}).parse(body);
      const recovery=secret();
      transaction(db,()=>{
        const row=db.prepare('select user_id from recoveries where digest=? and expires>?').get(digest(jar.get('eeon_reset')?.value),Date.now());
        if(!row)throw new Failure('forbidden');
        db.prepare('update accounts set password_hash=?,recovery_hash=? where user_id=?').run(hash(data.password),digest(recovery),row.user_id);
        db.prepare('delete from sessions where user_id=?').run(row.user_id);
        db.prepare('delete from recoveries where user_id=?').run(row.user_id);
      });
      jar.delete('eeon_reset');return {recovery};
    }
    throw new Failure('not_found');
  }finally{db.close()}
}