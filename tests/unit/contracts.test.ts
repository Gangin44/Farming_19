import {expect,it} from 'vitest';
import {edit,uuid,koreaTime} from '../../src/lib/contracts';

it('UTC → 한국 자정, 경계와 엄격 입력',()=>{
  expect(koreaTime('2030-01-01T14:59:59Z')).toContain('2030. 1. 1.');
  expect(koreaTime('2030-01-01T15:00:00Z')).toContain('2030. 1. 2.');
  expect(uuid.safeParse('A').success).toBe(false);
  expect(edit.safeParse({goal:'test',role:'admin'}).success).toBe(false);
});