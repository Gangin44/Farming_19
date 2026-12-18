import {expect,it} from 'vitest';
import {analyze,progress,recalculate,simulate,todayClasses,type Log,type Scenario} from '../../src/lib/learning';
const log=(id:string,score:number):Log=>({subject:'수학',kind:'교과',day:'2026-12-18',reflection:'',minutes:60,study_log_id:id,score});
it('05 점수 결측·추이·예측 보존 및 후속 평가 정정',()=>{
  const logs=[log('a',60),log('b',75)];
  const s={subject:'수학',hours:1} as Scenario;
  expect(analyze(logs)[0].score).toBe(null);
  expect(analyze(logs)[1].delta).toBe(15);
  expect(simulate(s,[logs[0]],[],[]).forecast).toBeNull();
  const plan={...simulate(s,logs,[],[]),plan_id:'sample'};
  expect(plan.forecast).toBe(90);
  expect(recalculate(plan,[...logs,log('c',80)])).toEqual({expected:90,actual:80,difference:-10});
  expect(recalculate(plan,[...logs,log('c',77)]).difference).toBe(-13);
  expect(progress([]).percent).toBeNull();
});
it('05.07 KST 자정부터 내일 일정 제외',()=>{
  const c=['14:59:59','15:00:00'].map((h,i)=>({subject:'수학',lesson_id:String(i),starts_at:'2026-12-18T'+h+'Z',ends_at:'2026-12-18T16:00Z'}));
  expect(todayClasses(c,'2026-12-18')).toEqual([c[0]]);
});
