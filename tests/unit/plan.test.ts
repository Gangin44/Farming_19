import {expect,test} from 'vitest';
import {doc,parsePlan} from '../../tools/plan.mjs';
test('필수 ID와 통과 증빙을 검증한다',()=>{
 const original=doc('coverage');
 expect(parsePlan(original).length).toBeGreaterThanOrEqual(273);
 for(const id of ['03.38','03.39','03.40','08.21','08.22']){
  const altered=original.split('\n').filter(line=>!line.startsWith('| '+id+' |')).join('\n');
  expect(()=>parsePlan(altered)).toThrow(/누락/);
 }
 expect(()=>parsePlan(original.replace(/^\| 01\.01 .*$/m,''))).toThrow(/누락/);
 expect(()=>parsePlan(original.replace(/^\| 01\.01 .*$/m,'| 01.01 | x | y | 통과 | — |'))).toThrow(/증빙/);
 expect(()=>parsePlan(original.replace('| 01.02 |','| 01.01 |'))).toThrow(/중복/);
});
