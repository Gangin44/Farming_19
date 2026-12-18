import {readFileSync} from 'node:fs';
export const doc=name=>readFileSync(new URL('../docs/'+name+'.md',import.meta.url),'utf8');
const expected=[19,34,40,28,30,19,34,22,22,25];
const pad=i=>String(i).padStart(2,'0');
export const stages=expected.map((_,i)=>pad(i+1));
export const statusNames=['미시험','통과','실패','모의','차단'];
export function parsePlan(raw=doc('coverage')){
 const rows=[], seen=new Set();
 let group='';
 for(const line of raw.split(/\r?\n/)){
  const h=line.match(/^## (\d{2}) /);
  if(h) group=h[1];
  if(!/^\|\s*\d/.test(line))continue;
  const fields=line.split('|').slice(1,-1).map(x=>x.trim());
  const [id,action,result,status,evidence]=fields, stage=id?.slice(0,2);
  if(fields.length!==5 || !/^\d{2}\.\d{2,}$/.test(id)||!action||!result||!stages.includes(stage)||stage!==group||seen.has(id)) throw Error('검증표 형식·그룹·중복을 확인하세요. '+id);
  if(!statusNames.includes(status)) throw Error('상태 오류 '+id);
  if(status!=='미시험'&&(!evidence||/^(—|-|미정|없음|N\/A|미시험|보류)$/i.test(evidence))) throw Error('증빙 또는 사유 필요 '+id);
  rows.push({id,action,result,status,evidence,stage,line});seen.add(id);
 }
 for(const [i,count] of expected.entries()){
  for(let n=1;n<=count;n++){
   const code=stages[i]+'.'+pad(n);
   if(!seen.has(code))throw Error('필수 시험 누락 '+code);
  }
 }
 return rows;
}
