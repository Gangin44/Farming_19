import {it,expect} from 'vitest';
import {health} from '../../src/lib/health';
it('허용된 실행 모드와 공개 서비스 상태를 반환한다',()=>{
  for(const mode of ['live','demo'])expect(health(mode)).toEqual({data:{status:'ok',service:'eeon',mode}});
  expect(health('invalid-mode')).toEqual({data:{status:'ok',service:'eeon',mode:'unconfigured'}});
});
