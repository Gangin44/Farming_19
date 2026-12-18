import {expect,it} from 'vitest';
import {forecast,cell,month,policyCSV,statistics} from '../../src/lib/operations';
it('09 기준월 경계, 월별 참여자 하한, 처리 가능 건수와 종사자 단위 구별',()=>{
 const p='2033-12',region='=2+3',rows=[{period:'2033-11',region,requests:12,people:10},{period:p,region,requests:15,people:11}];
 const staff={period:'2033-11',region,title:'교육 인력',value:'6',unit:'명',collected_on:'2033-12-02'};
 const capacity={...staff,period:'2034-01',value:'12',unit:'건',metadata:{metric:'monthly_match_capacity'}};
 expect(month(p,1)).toBe('2034-01');
 expect(forecast(p,[{...rows[1],people:9}],[])).toEqual([]);
 expect(forecast(p,[rows[1]],[])[0].estimate).toBeNull();
 expect(forecast(p,rows,[staff])[0]).toMatchObject({estimate:18,capacity:null,shortage:null});
 expect(forecast(p,rows,[{...capacity,value:'0'}])[0].shortage).toBe(18);
 expect(forecast(p,rows,[capacity,capacity])[0].capacity).toBeNull();
 const data=forecast(p,rows,[staff,capacity]);expect(data[0].shortage).toBe(6);
 expect(policyCSV(data,true)).toContain('"\'=2+3"');
 for(const sign of ['+','-','@','='])expect(cell(' \t'+sign+'x').startsWith('"\'')).toBe(true);
 expect(cell('A"B')).toBe('"A""B"');
});
it('09 수집 성공 후 실패하면 최신 정상 시각을 유지한다',()=>{
 const runs=['success','failed'].map((status,i)=>({dataset_id:'resources',status,created_at:'2033-11-0'+(i+1),summary:{}}));
 const stats=statistics({runs,sources:['api','file','demo'].map(mode=>({provider:'자료',dataset_id:mode,records:1,mode,collected:'2033-11-01'}))});
 expect(stats).toHaveLength(4);
 expect(stats.find(x=>x.dataset_id==='resources')).toMatchObject({success:1,failed:1,lastGood:'2033-11-01',state:'failed'});
});
