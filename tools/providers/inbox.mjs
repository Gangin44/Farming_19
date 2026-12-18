import {readFileSync,realpathSync,statSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {ensure} from '../../src/server/catalog/normalize.mjs';

export function inbox(file,encoding='utf-8'){
  const root=resolve('data/inbox'),path=realpathSync(resolve(root,file));
  ensure(dirname(path)===root&&statSync(path).size<=50000000,'inbox');
  ensure(['utf-8','euc-kr'].includes(encoding),'encoding');
  return new TextDecoder(encoding,{fatal:true}).decode(readFileSync(path));
}
