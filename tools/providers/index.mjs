import {jobs,majors} from './career.mjs';
import {welfare,agencies,centers,gov24} from './public.mjs';
import {schools} from './schools.mjs';
import {ensure,normalize} from '../../src/server/catalog/normalize.mjs';
export const adapters={
  '15090532':['한국사회보장정보원',welfare(true)],'15108347':['한국사회보장정보원',welfare(false)],'15057683':['한국사회보장정보원',agencies],
  '15113968':['행정안전부',gov24],'15109781':['성평등가족부',centers],jobs:['커리어넷',jobs],MAJOR:['커리어넷',majors],
  ...Object.fromEntries(['15158665','15158666','15158955','15158684'].map(id=>[id,['한국대학교육협의회',schools(id)]]))
};
export async function collect(id,get,options,one){
  ensure(Object.hasOwn(adapters,id),'dataset');
  const [provider,adapter]=adapters[id],size=one?1:50;
  const all=[],seen=new Set();
  for(let page=1;page<=1000;page++){
    const {rows,total}=await adapter.list(get,page,size,options);
    ensure(Array.isArray(rows),'schema');ensure(!one||rows.length>0,'empty');
    if(total!==undefined)ensure(Number.isSafeInteger(Number(total))&&Number(total)>=all.length+rows.length,'count');
    for(const item of one?rows.slice(0,1):rows){
      const data=await adapter.map(get,item,options);
      const entry=normalize(data.kind?'resources':'opportunities',id,{provider,source_mode:'api',...data},{...options,api:true,url:options.url||`https://www.data.go.kr/data/${id}/openapi.do`});
      ensure(!seen.has(entry.source_id),'duplicate_page');seen.add(entry.source_id);all.push(entry);
    }
    if(!rows.length)ensure(all.length&&(!total||all.length===Number(total)),'empty');
    if(one||Number(total)===all.length||(!total&&rows.length<size&&id!=='jobs')||!rows.length)return all;
  }
  ensure(false,'page_limit');
}