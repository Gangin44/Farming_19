import {csv,normalize,ensure,stableId,standard,datasets} from '../../src/server/catalog/normalize.mjs';
const requirements=['소득기준 상세내용','성적기준 상세내용','지원내역 상세내용'];
const date=d=>/^\d{8}$/.test(d)?d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6):d;
export const fileIds=[...datasets,'15116988','15028252','3071171'];
export function fromFile(id,text,options,onInvalid){
  if(datasets.includes(id))return standard(id,text,options);
  ensure(fileIds.includes(id),'dataset');
  const common={provider:'한국장학재단',source_mode:'file',source_url:`https://www.data.go.kr/data/${id}/fileData.do`};
  if(id==='3071171'){
    const year=String(options.year??'');
    ensure(/^\d{4}$/.test(year),'tuition_year');
    return csv(text,['대학명','지역별','평균등록금(원)']).flatMap((r,index)=>{
      const raw=r['평균등록금(원)'];
      const reason=!r.대학명?'school_missing':!r.지역별?'region_missing':!raw?'tuition_missing':
        /^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]+)?$/.test(raw)?null:'tuition_format';
      if(reason){
        ensure(onInvalid,reason);
        onInvalid({record:index+1,reason});
        return [];
      }
      // The official annual mean can contain fractional won. Keep its decimal precision.
      return [normalize('resources',id,{...common,external_id:stableId([year,r.대학명,r.지역별]),kind:'대학',title:r.대학명,region:r.지역별,
        period:year,value:raw.replaceAll(',',''),unit:'원',description:'분교·캠퍼스 통합 연간 평균등록금',
        metadata:{original_amount:raw,school_type:r.학제별,establishment:r.설립별}},options)];
    });
  }
  const college=id==='15028252',target=college?['대학구분','학과구분']:['학교구분'],website=college?'홈페이지 주소':'홈페이지주소';
  return csv(text,['운영기관명','상품명','모집시작일','모집종료일',...requirements,...target,website]).map(r=>{
    const audience=target.map(k=>r[k]).join(' ');
    ensure(r.운영기관명&&r.상품명&&r.모집시작일&&audience.trim(),'funding');
    const product=[r.상품구분,r.학자금유형구분,r.상품명].filter(Boolean).join(' ');
    const loan=/대출|융자/.test(product);
    return normalize('opportunities',id,{...common,external_id:stableId([r.운영기관명,r.상품명,audience,date(r.모집시작일)]),title:r.상품명,
      category:loan?'교육비':'장학',audience:college?'college':'unknown',starts_on:date(r.모집시작일),ends_on:date(r.모집종료일),
      eligibility:[audience,...requirements.slice(0,2).map(k=>r[k]),r['특정자격 상세내용'],r['지역거주여부 상세내용']].filter(Boolean).join(' · '),benefit:r[requirements[2]],
      metadata:{agency:r.운영기관명,homepage:r[website],audience,grade:r.학년구분,product:loan?'대출':/장학/.test(product)?'장학':'확인 필요',graduate:audience.includes('대학원')}},options);
  });
}
