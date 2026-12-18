import 'server-only';
import {randomBytes,scryptSync,timingSafeEqual} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {z} from 'zod';
import {Failure,actor} from '@/lib/contracts';
import {ageCheck,permissions,type Account,type Entry,type Profile,type Purpose} from '@/lib/account';

const clock=()=>process.env.EEON_TEST_DB?new Date('2030-01-01T00:00:00Z'):new Date();
export const secret=()=>randomBytes(24).toString('base64url');
export function hash(value:string,salt=secret()){
  return salt+':'+scryptSync(value,salt,64).toString('hex');
}
export function passwordMatches(value:string,saved:string){
  return timingSafeEqual(Buffer.from(hash(value,saved.split(':')[0])),Buffer.from(saved));
}
export function account(db:DatabaseSync,uid:string):Account{
  const me=actor.parse(db.prepare('select user_id,role from profiles where user_id=?').get(uid));
  const row=db.prepare('select age_band,age_recheck_at,verification_status,profile from accounts where user_id=?').get(uid)!;
  const history=db.prepare('select purpose,version,created_at,guardian_verified_at,revoked_at from consents where user_id=? order by rowid desc').all(uid).map(row=>({...row}) as unknown as Entry);
  const now=clock();
  const valid=db.prepare(`select 1 from identity_checks where user_id=? and verification_method='demo_mock' and status='verified' and verified_at<=? and expires_at>?`).get(uid,now.toISOString(),now.toISOString());
  const expiration=row.age_recheck_at as string|null;
  const band=expiration&&Date.parse(expiration)>+now?row.age_band as Account['age_band']:'unknown';
  const allowed=valid?permissions(band,expiration,history,now):[];
  return {...me,profile:allowed.includes('profile')&&row.profile?JSON.parse(String(row.profile)):null,verification_status:row.verification_status as Account['verification_status'],age_band:band,age_recheck_at:expiration,method:valid?'demo_mock':null,allowed,history};
}
export function addConsent(db:DatabaseSync,uid:string,purpose:Purpose){
  db.prepare(`insert or ignore into consents values(?,?,?,'v1',?,null,null)`).run(crypto.randomUUID(),uid,purpose,clock().toISOString());
}
export function updateConsent(db:DatabaseSync,uid:string,op:string,purpose:Purpose){
  const now=clock().toISOString();
  if(op==='consents'){
    if(db.prepare('select 1 from consents where user_id=? and purpose=? and revoked_at is null').get(uid,purpose))throw new Failure('invalid_state');
    addConsent(db,uid,purpose);
  }
  else if(op==='withdraw_consent'){
    if(!db.prepare('update consents set revoked_at=? where user_id=? and purpose=? and revoked_at is null').run(now,uid,purpose).changes)throw new Failure('invalid_state');
  }else{
    const me=account(db,uid);
    if(me.age_band!=='under14'||me.method!=='demo_mock')throw new Failure('invalid_state');
    if(!db.prepare('update consents set guardian_verified_at=? where user_id=? and purpose=? and guardian_verified_at is null and revoked_at is null').run(now,uid,purpose).changes)throw new Failure('invalid_state');
  }
}
export function identify(db:DatabaseSync,uid:string,input:unknown){
  const {birth}=z.strictObject({birth:z.iso.date()}).parse(input);
  const now=clock();
  const age=ageCheck(birth,now);
  if(!age.age_recheck_at)throw new Failure('invalid_input');
  db.prepare('update accounts set age_band=?,age_checked_at=?,age_recheck_at=? where user_id=?').run(age.age_band,now.toISOString(),age.age_recheck_at,uid);
  db.prepare(`update identity_checks set status='superseded' where user_id=?`).run(uid);
  db.prepare(`insert into identity_checks values(?,?,'demo_mock','verified',?,?)`).run(crypto.randomUUID(),uid,now.toISOString(),age.age_recheck_at);
}
export function save(db:DatabaseSync,me:Account,profile:Profile){
  const prior=me.profile;
  if('major' in profile&&(!prior||!('major' in prior)||prior.major!==profile.major||prior.subjects!==profile.subjects||prior.experience!==profile.experience)){
    db.prepare(`update accounts set verification_status='pending' where user_id=?`).run(me.user_id);
    db.prepare('update profiles set verified=0 where user_id=?').run(me.user_id);
  }
  db.prepare('update accounts set profile=? where user_id=?').run(JSON.stringify(profile),me.user_id);
}
