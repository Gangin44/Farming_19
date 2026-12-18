import {ensure,stableId} from '../../src/server/catalog/normalize.mjs';
const base='https://apis.data.go.kr/';
const central=base+'B554287/NationalWelfareInformationsV001/NationalWelfare';
const local=base+'B554287/LocalGovernmentWelfareInformations/LcgvWelfare';
const gov='https://api.odcloud.kr/api/gov24/v3/service';
export function welfare(national){
  const prefix=national?central:local;
  return {
    async list(get,pageNo,numOfRows){return get(prefix+(national?'listV001':'list'),{pageNo,numOfRows,...national?{callTp:'L',srchKeyCode:'001'}:{}},'servId')},
    async map(get,item){
      ensure(item.servId&&item.servNm);
      const {rows}=await get(prefix+(national?'detailedV001':'detailed'),{servId:item.servId,...national?{callTp:'D'}:{}},'servId');
      ensure(rows.length===1&&rows[0].servId===item.servId,'join');
      const d=rows[0];
      return {external_id:item.servId,title:item.servNm,category:'복지',region:[item.ctpvNm,item.sggNm].filter(Boolean).join(' '),
        eligibility:[d.tgtrDtlCn||d.sprtTrgtCn,d.slctCritCn].filter(Boolean).join(' '),benefit:d.alwServCn||item.servDgst,
        source_url:item.servDtlLink,contact:item.rprsCtadr,metadata:{implementation_start:d.enfcBgngYmd,implementation_end:d.enfcEndYmd,method:d.aplyMtdCn,agency:item.jurMnofNm||item.bizChrDeptNm}};
    }
  };
}
export const gov24={
  async list(get,page,perPage){const r=await get(gov+'List',{page,perPage,returnType:'JSON'});return {rows:r.data,total:r.totalCount}},
  async map(get,item){
    const id=item.서비스ID;ensure(id&&item.서비스명);
    const {data}=await get(gov+'Detail',{page:1,perPage:1,returnType:'JSON','cond[서비스ID::EQ]':id});
    ensure(data?.length===1&&data[0].서비스ID===id,'join');
    const d=data[0];
    const link=d.온라인신청사이트URL;
    return {external_id:String(id),title:item.서비스명,category:'복지',eligibility:[d.지원대상,d.선정기준].filter(Boolean).join(' · '),benefit:d.지원내용,source_url:item.상세조회URL,
      apply_url:typeof link==='string'&&/^https:\/\/\S+$/.test(link)?link:'',contact:d.문의처,metadata:{deadline:d.신청기한,agency:d.소관기관명,method:d.신청방법,office:d.접수기관명}};
  }
};
export const centers={
  list:(get,pageNo,numOfRows)=>get(base+'1383000/gmis/teenDscsnSrcnServiceV2/getTeenDscsnSrcnListV2',{pageNo,numOfRows,type:'xml'},'cnterNm'),
  map:(_,r)=>{
    ensure(r.cnterNm&&r.ctpvNm&&(r.roadNmAddr||r.lotnoAddr)&&r.rprsTelno);
    return {external_id:stableId([r.ctpvNm,r.sggNm,r.cnterNm]),kind:'기관',title:r.cnterNm,region:[r.ctpvNm,r.sggNm].filter(Boolean).join(' '),
      contact:r.rprsTelno,metadata:{address:r.roadNmAddr||r.lotnoAddr,hours:r.operHrCn,closed:r.hldyCn,reference:r.crtrYmd,method:r.utztnMthdCn}};
  }
};
export const agencies={
  list:(get,pageNo,numOfRows)=>get('https://api.socialservice.or.kr:444/api/service/provider/providerList',{pageNo,numOfRows},'providerId'),
  map:(_,r)=>{ensure(r.providerId&&r.providerName&&r.address);return {external_id:r.providerId,kind:'기관',title:r.providerName,region:[r.sidoName,r.signguName].filter(Boolean).join(' ')||r.address,contact:r.telNumber,metadata:{address:r.address,service:r.serviceName}}}
};