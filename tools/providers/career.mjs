import {ensure} from '../../src/server/catalog/normalize.mjs';
const jobsBase='https://www.career.go.kr/cnet/front/openapi/';
const majorBase='https://www.career.go.kr/cnet/openapi/getOpenApi';
export const jobs={
  async list(get,pageIndex){
    const result=await get(jobsBase+'jobs.json',{pageIndex});
    return {rows:result.jobs,total:result.count};
  },
  async map(get,row){
    ensure(row.job_cd&&row.job_nm);
    const detail=await get(jobsBase+'job.json',{seq:row.job_cd});
    const info=Array.isArray(detail.baseInfo)?detail.baseInfo[0]:detail.baseInfo;
    ensure(info&&String(info.job_cd)===String(row.job_cd),'join');
    return {kind:'직업',external_id:String(row.job_cd),title:row.job_nm,metadata:{work:row.work,certifications:detail.certiList,majors:detail.departList}};
  }
};
const common=gubun=>({svcType:'api',contentType:'json',gubun});
export const majors={
  async list(get,thisPage,perPage,{gubun}){
    ensure(typeof gubun==='string'&&gubun.trim(),'gubun');
    const data=await get(majorBase,{...common(gubun),svcCode:'MAJOR',thisPage,perPage});
    return {rows:data.dataSearch?.content};
  },
  async map(get,r,{gubun}){
    ensure(r.majorSeq&&r.mClass&&r.lClass);
    const data=await get(majorBase,{...common(gubun),svcCode:'MAJOR_VIEW',majorSeq:r.majorSeq});
    const rows=data.dataSearch?.content;
    ensure(Array.isArray(rows)&&rows.length===1&&rows[0]&&Object.keys(rows[0]).length&&String(rows[0].majorSeq)===String(r.majorSeq),'join');
    return {kind:'학과',external_id:String(r.majorSeq),title:r.mClass,metadata:{gubun,lClass:r.lClass,detail:rows[0]}};
  }
};