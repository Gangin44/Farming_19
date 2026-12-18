import {doc,parsePlan,stages} from './plan.mjs';
const id=process.argv[2];
if(!stages.includes(id)){console.error('node tools/brief.mjs 01  (01~10)');process.exit(1)}
const rows=parsePlan().filter(r=>r.stage===id);
const spec=doc('REQUIREMENTS').split(/\r?\n/).find(l=>l.startsWith('| '+id+' |'));
if(!spec)throw Error('요구사항 매핑 누락 '+id);
const handoff=doc('PROGRESS').trim();
console.log('이번 구현 범위 · 원안 그림 · 수행계획 절 · 이전 문안 · 요구사항\n'+spec);
console.log(handoff);
console.log('\n이번 단계 '+rows.length+'건 · ID / 동작 / 기대 결과 / 상태 / 증빙');
for(const r of rows)console.log(r.line);
