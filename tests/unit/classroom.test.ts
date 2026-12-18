import {expect,it} from 'vitest';
import {outside,needsHelp,fileInfo,evaluation} from '../../src/lib/classroom';
it('07 연락처와 우회 표기, 도움 표현, 첨부와 성적 범위',()=>{
 for(const v of ['０１０ １１１１ ２２２２','a@example.invalid','카 카 오 톡','https://example.invalid'])expect(outside(v)).toBe(true);
 expect(outside('수학 문제 10개 풀기')).toBe(false);
 expect(needsHelp('도움이 필요해요')).toBe(true);
 expect(fileInfo.safeParse({mime:'text/html',bytes:50}).success).toBe(false);
 expect(fileInfo.safeParse({mime:'image/png',bytes:10485761}).success).toBe(false);
 expect(evaluation.safeParse({score:101,understanding:'응용',body:'풀이'}).success).toBe(false);
});
import {randomBytes,randomUUID} from 'node:crypto';
import {TokenVerifier} from 'livekit-server-sdk';
import {vi} from 'vitest';
import {roomGrant} from '../../src/server/room-grant';
vi.mock('server-only',()=>({}));
it('07 네트워크 없이 일회용 키로 발급한 방별 권한을 대조한다',async()=>{
 const lid=randomUUID(),id=randomUUID(),key=randomUUID(),secret=randomBytes(36).toString('hex');
 await expect(roomGrant(lid,id,false,key,secret)).rejects.toThrow();
 const signed=await roomGrant(lid,id,true,key,secret);
 const claims=await new TokenVerifier(key,secret).verify(signed);
 expect(claims.video).toMatchObject({room:'lesson-'+lid,roomRecord:false,roomJoin:true,canPublishData:false});
 const ttl=JSON.parse(Buffer.from(signed.split('.')[1],'base64url').toString()).exp-Math.floor(Date.now()/1000);
 expect(ttl).toBeLessThanOrEqual(60);expect(ttl).toBeGreaterThan(0);
});
