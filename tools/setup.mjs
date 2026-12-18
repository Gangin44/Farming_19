import { copyFileSync, constants, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const [maj,min] = process.versions.node.split('.').map(Number);
if (!(maj === 24 || (maj === 22 && min >= 17))) {
  console.error('이 패키지는 Node.js 24 또는 22.17 이상 22.x를 대상으로 합니다.');process.exit(1);
}
try {
  copyFileSync('.env.example','.env.local',constants.COPYFILE_EXCL);
  console.log('Created .env.local (no credentials).');
} catch(e) {
  if(e.code!=='EEXIST') throw e;
  console.log('Preserved your existing .env.local.');
}
for(const p of ['artifacts','private','data/inbox','supabase/migrations'])mkdirSync(p,{recursive:true});
await import('./doctor.mjs');
