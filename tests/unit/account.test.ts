import {expect,it,vi} from 'vitest';
import {ageCheck,permissions,canJoin,type Method,type Purpose} from '../../src/lib/account';
import {compareIdentity} from '../../src/server/portone';
vi.mock('server-only',()=>({}));
const now=new Date('2030-01-01T15:00:00Z');
it('같은 출생연도, 한국 생일 경계·확인 만료·철회',()=>{
  const before=ageCheck('2016-01-02',new Date(+now-1));
  expect(before).toEqual({age_band:'under14',age_recheck_at:now.toISOString()});
  expect(ageCheck('2016-01-02',now).age_band).toBe('14plus');
  expect(ageCheck('2016-01-03',now).age_band).toBe('under14');
  expect(ageCheck('2016',now).age_band).toBe('unknown');
  const entry={version:'v1',purpose:'lesson' as const,created_at:now.toISOString(),guardian_verified_at:null,revoked_at:null};
  const future=new Date(+now+1000).toISOString();
  expect(permissions('unknown',future,[entry],now)).toEqual([]);
  expect(permissions('14plus',now.toISOString(),[entry],now)).toEqual([]);
  expect(permissions('under14',future,[entry],now)).toEqual([]);
  expect(permissions('under14',future,[{...entry,guardian_verified_at:now.toISOString()}],now)).toEqual(['lesson']);
  expect(permissions('14plus',future,[{...entry,revoked_at:now.toISOString()}],now)).toEqual([]);
});
it('입장 정책은 양측과 환경을 대조',()=>{
  const person=(method:Method,invited=true)=>({method,invited,allowed:['lesson'] as Purpose[]});
  const live=person('provider_live'),test=person('provider_test');
  expect(canJoin('production',false,true,true,false,live,live)).toBe(true);
  for(const other of [test,person('admin_verified'),person('demo_mock')])expect(canJoin('production',true,true,true,false,live,other)).toBe(false);
  expect(canJoin('test_only',false,true,true,false,test,test)).toBe(false);
  expect(canJoin('test_only',true,true,true,false,test,person('provider_test',false))).toBe(false);
  expect(canJoin('test_only',true,true,true,false,test,test)).toBe(true);
  expect(canJoin('production',false,true,true,true,live,live)).toBe(false);
});
it('PortOne 합성 응답의 채널·대상·시각·취소 판별',()=>{
  const fixture={id:'synthetic',verifiedAt:now.toISOString(),status:'VERIFIED',channel:{key:'fixture',type:'TEST'},verifiedCustomer:{id:'child',birthDate:'2016-02-01'}};
  const compare=(patch:object,test=true,issued=+now)=>compareIdentity({...fixture,...patch},'synthetic','child','fixture',test,issued,now);
  expect(compare({}).method).toBe('provider_test');
  expect(()=>compare({},false)).toThrow();
  expect(()=>compare({},true,+now-610000)).toThrow();
  for(const patch of [{id:'other'},{status:'FAILED'},{verifiedCustomer:{id:'other',birthDate:'2016-02-01'}}])expect(()=>compare(patch)).toThrow();
});
it('주요 글자 4.5:1, 경계 3:1',()=>{
  function light(hex:string){return hex.match(/../g)!.map(h=>parseInt(h,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0)}
  for(const [ink,surface] of [['191b2a','ffffff'],['5e6275','ffffff'],['554ecf','ecebff'],['554ecf','ffffff'],['5a60d9','ffffff'],['635de0','ffffff'],['14705c','e1f7ef'],['784600','fff3dc'],['ae2f43','fdebee']])expect((light(surface)+.05)/(light(ink)+.05)).toBeGreaterThanOrEqual(4.5);
  expect(1.05/(light('7c8094')+.05)).toBeGreaterThanOrEqual(3);
});
it('02.28·29 복구 표식은 본인·세션·서명·10분 기한을 모두 대조한다',async()=>{
  const {recoveryTicket,validRecovery}=await import('../../src/server/recovery');
  const time=Date.parse('2026-12-18T03:00Z');
  const ticket=recoveryTicket('A','session-1','test-key',time);
  expect(validRecovery(ticket,'A','session-1','test-key',time+599999)).toBe(true);
  expect(validRecovery(ticket,'A','session-1','test-key',time+600000)).toBe(false);
  expect(validRecovery(ticket,'B','session-1','test-key',time)).toBe(false);
  expect(validRecovery(ticket,'A','session-2','test-key',time)).toBe(false);
  expect(validRecovery(ticket,'A','session-1','other',time)).toBe(false);
  expect(validRecovery('A','A','session-1','test-key',time)).toBe(false);
});
