import {expect,it} from 'vitest';
import {popular,defaultPrefs,displayable,allowedAlert,type Thread} from '../../src/lib/social';
it('08 반응 순, 동점 최신 순 및 이력서와 알림 경계',()=>{
 const rows=[2,0,3,2,1].map((reactions,i)=>({reactions,post_id:String(i),created_at:'2026-01-0'+(i+1)} as Thread));
 expect(popular(rows).map(x=>x.post_id)).toEqual(['2','3','0']);
 expect(allowedAlert({...defaultPrefs,community:false},'comment')).toBe(false);
 for(const title of ['상 담 본문','복지 지원','수급','전화번호'])expect(displayable(title)).toBe(false);
});
