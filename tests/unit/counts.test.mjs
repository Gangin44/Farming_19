import {expect,it} from 'vitest';
import {countOpportunities} from '../../tools/providers/counts.mjs';
it('10 지원 건수에서 합성·대학·미검토·같은 사업 회차를 제외하고 접수 기간을 분리한다',()=>{
 const r={source_mode:'file',opportunity_id:'same',version:'1',source_updated_on:'2026-12-18',
  source_url:'https://www.data.go.kr/',audience:'youth',review:false,region:'전국',grade_min:'1',grade_max:'12',
  apply_url:'https://www.data.go.kr/',eligibility:'청소년',opens_at:'2026-01-01T00:00:00Z',closes_at:'2026-12-18T14:59:59.999Z'};
 const list=[r,{...r,source_mode:'api'},{...r,opportunity_id:'other',closes_at:'2026-10-01T00:00:00Z'},
  {...r,source_mode:'demo'},{...r,audience:'college'},{...r,review:true},{...r,source_url:'https://example.invalid/'}];
 expect(countOpportunities(list,new Date(r.closes_at))).toEqual({unique:2,open:1,excluded:{demo:1,college:1,review:2,duplicate:1},target:1000,gap:998});
 expect(countOpportunities(list,new Date('2026-12-18T15:00:00Z')).open).toBe(0);
});
