import {parsePlan,stages,statusNames} from './plan.mjs';
const rows=parsePlan(), flags=new Set(process.argv.slice(2));
function report(label,group){
 const count=s=>group.filter(r=>r.status===s).length;
 console.log(label+'  '+count('통과')+'/'+group.length+' ('+(100*count('통과')/group.length).toFixed(1)+'%)  '+statusNames.filter(s=>s!=='통과').map(s=>s+' '+count(s)).join('  '));
}
for(const id of stages)report(id,rows.filter(r=>r.stage===id));
report('제품 기능',rows.filter(r=>r.stage!=='10'));
report('통합·제출',rows.filter(r=>r.stage==='10'));
console.log('검증표 기록 집계입니다. 시험을 실행하거나 증빙의 내용·파일을 검사하지 않습니다.');
const left=rows.filter(r=>r.status!=='통과');
if(flags.has('--remaining'))for(const r of left)console.log(r.id+' '+r.status+' · '+r.action);
if(flags.has('--strict')&&left.length)process.exitCode=1;
