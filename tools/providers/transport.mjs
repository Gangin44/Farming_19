import {SaxesParser} from 'saxes';
import {ensure,Invalid} from '../../src/server/catalog/normalize.mjs';

export function address(endpoint,params,env){
  const url=new URL(endpoint);
  ensure(url.protocol==='https:'&&!url.username&&!url.password&&!url.search,'host');
  const query=new URLSearchParams(params);
  const career=url.host==='www.career.go.kr';
  if(url.host==='api.socialservice.or.kr:444')ensure(![...query.keys()].some(k=>/key|auth|token/i.test(k)),'host');
  else{
    ensure(career||['apis.data.go.kr','api.odcloud.kr'].includes(url.host),'host');
    const key=career?env.CAREERNET_API_KEY:env.DATA_GO_KR_SERVICE_KEY;
    ensure(key&&!/\s|%[a-f0-9]{2}/i.test(key),'decoding_key');
    query.set(career?'apiKey':'serviceKey',key);
  }
  url.search=query.toString();return url;
}
function result(code){
  if(['0','00','000','0000','INFO-000','SUCCESS'].includes(code))return;
  if(['20','21','29','30','31','401','403'].includes(code))throw new Invalid('authentication');
  if(['22','429'].includes(code))throw new Invalid('quota');
  if(['03','INFO-200'].includes(code))throw new Invalid('empty');
  throw new Invalid('provider');
}
export function xml(text,marker){
  const parser=new SaxesParser({xmlns:true});
  const stack=[],rows=[],codes=[];let total;
  parser.on('doctype',()=>{throw new Invalid('doctype')});
  parser.on('opentag',tag=>{ensure(stack.length<64);stack.push({name:tag.local,text:'',fields:Object.create(null)})});
  const append=value=>{if(stack.length)stack.at(-1).text+=value};
  parser.on('text',append);parser.on('cdata',append);
  parser.on('closetag',()=>{
    const {name,text,fields}=stack.pop(),value=text.trim();
    if(['resultCode','returnReasonCode','errCode'].includes(name))codes.push(value);
    if(name==='totalCount'){ensure(/^\d+$/.test(value));total=Number(value)}
    if(Object.hasOwn(fields,marker))rows.push({...fields});
    if(stack.length&&value)stack.at(-1).fields[name]=value;
  });
  parser.write(text).close();
  ensure(codes.length,'result_code');codes.forEach(result);
  ensure(rows.length||total===0,'schema');return {rows,total};
}
export async function request(endpoint,params,env,state,marker){
  const url=address(endpoint,params,env);
  state.calls++;state.transport='실패';
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)}).catch(()=>{throw new Invalid('network')});
  if(!response.ok)result(String(response.status));
  state.transport='성공';state.validation='실패';
  ensure(Number(response.headers.get('content-length'))<=10000000,'size');
  const text=await response.text();ensure(text.length<=10000000,'size');
  for(const key of [env.DATA_GO_KR_SERVICE_KEY,env.CAREERNET_API_KEY])if(key)ensure(!text.includes(key)&&!text.includes(encodeURIComponent(key)),'unsafe');
  if(marker)return xml(text,marker);
  if(text.trim().startsWith('<')){xml(text,'__none__');throw new Invalid('format')}
  const doc=JSON.parse(text);
  if(doc.code!==undefined)result(String(doc.code));
  return doc;
}