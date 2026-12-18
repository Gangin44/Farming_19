import {expect,it} from 'vitest';
import {available,rankMentor,type Mentor} from '../../src/lib/matching';
const profile:Mentor={subjects:'수학',major:'공학',style:'온라인',intro:'기초 실습',experience:'로봇 공학 수업',slots:[{day:'화',start:'17:00',end:'20:00'}]};
it('06 화요일 18~19시 과목·방식과 전체 구간만 허용한다',()=>{
 const candidates=[profile,{...profile,slots:[{day:'화' as const,start:'19:00',end:'20:00'}]},{...profile,subjects:'영어'}];
 const a={subject:'수학',lesson_type:'online' as const,starts_at:'2030-01-01T09:00:00Z',ends_at:'2030-01-01T10:00:00Z'};
 expect(candidates.map(p=>available(p,a))).toEqual([true,false,false]);
 expect(available(profile,{...a,lesson_type:'offline'})).toBe(false);
 expect(available(profile,{...a,ends_at:'2030-01-01T11:00:01Z'})).toBe(false);
 const p={grade:'고1',region:'서울',interests:'공학',goal:'로봇',achievement:'기초',needs:''};
 expect(rankMentor(profile,p,'실습').rank).toBe(5);
 expect(rankMentor({...profile,major:'영어',intro:'고급',experience:'영어 발표'},p,'실습').rank).toBe(0);
});
