import {ensure,stableId} from '../../src/server/catalog/normalize.mjs';
const routes={
  '15158665':['SchoolInfoService/getSchoolInfo','schlKrnNm','schlNm','대학'],
  '15158666':['SchoolMajorInfoService/getSchoolMajorInfo','schlKrnNm','korMjrNm','학과'],
  '15158955':['BasicInformationService_1/getUniversityMajorCode','schlId','schlMjrId','학과'],
  '15158684':['StudentService/getComparisonInsideFixedNumberFreshmanCompetitionRate','schlId','schlId','대학']
};
export function schools(dataset){
  const [route,param,marker,kind]=routes[dataset];
  return {
    list(get,pageNo,numOfRows,options){
      const {svyYr}=options;
      ensure(/^\d{4}$/.test(svyYr)&&typeof options[param]==='string'&&options[param].trim(),'school_filter');
      return get('https://apis.data.go.kr/B340014/'+route,{pageNo,numOfRows,svyYr,[param]:options[param]},marker);
    },
    map(_,r,opts){
      const school=r.schlNm||r.korSchlNm||r.schlKrnNm;
      ensure(school&&r[marker]&&r.svyYr===opts.svyYr&&(!opts.schlId||opts.schlId===r.schlId),'school_join');
      if(kind==='학과')ensure(r.korMjrNm);
      const code=r.schlMjrId||r.kediMjrId||r.indctId||r.schlId;
      ensure(code,'school_id');
      const external_id=stableId([r.svyYr,r.schlId||school,code,r.clgNm,r.dghtDivNm,r.psbsDivNm,r.indctYr]);
      return {external_id,kind,title:[school,r.korMjrNm,dataset==='15158684'?'정원 내 신입생 경쟁률':''].filter(Boolean).join(' '),region:r.mjrAreaNm||r.pbnfAreaNm,metadata:r};
    }
  };
}