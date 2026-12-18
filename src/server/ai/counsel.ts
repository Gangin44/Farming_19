import 'server-only';
import {z} from 'zod';
import {motives,tags,type Motive,type Guidance} from './provider';
import type {AiConsultationInput,RecommendationResult,RecommendationItem as Item} from './index';

export const dialogueInput=z.strictObject({
  previous:z.enum(motives).optional(),
  focus:z.array(z.uuid()).max(4).default([]),
});
type Context=z.infer<typeof dialogueInput>;
type Ref={source_id:string;title:string;kind:string;subject:string};
const compact=(v:string)=>v.normalize('NFKC').replaceAll(/\s/g,'').toLowerCase();

export function motive(question:string,previous?:Motive):Motive{
  if(/장학|교육비|지원금|복지|학자금|지원.?정보|대외활동|봉사|공모전|신청|접수|마감/.test(question))return '학자금';
  if(/등록금|학비|얼마|대학(?:교)?.?(?:비용|비교)/.test(question))return '등록금';
  if(/멘토|과외|선생님/.test(question))return '멘토 찾기';
  if(/면접|자소서|자기소개|원서/i.test(question))return '면접 준비';
  if(/성적|시험|수학|영어|국어|점수|학습|오답|과제|문제집|복습|공부/.test(question))return '학습 계획';
  if(/다음|실습|활동|무엇부터|뭐부터|시작|해볼|해 볼|준비|로드맵/.test(question))return '다음 활동';
  if(/학과|전공|학부|비교|차이|둘 중/.test(question))return '전공 비교';
  if(/대학교|대학/.test(question))return '진로 탐색';
  if(/진로|관심|꿈|직업|좋아|흥미|적성|대신|말고/.test(question))return '진로 탐색';
  return previous??'진로 탐색';
}

// Resolve each short reply against this student's newly fetched evidence. No transcript is persisted or sent.
export function counselRank<T extends Ref>(refs:T[],question:string,ctx:Context,score:Map<string,number>,
  hints:string[],intent:Motive){
  const q=compact(question.split(/말고|대신|아니라/).at(-1)??question);
  const exact=refs.filter(r=>compact(r.title).length>=2&&q.includes(compact(r.title)));
  if(intent==='등록금'&&!exact.length){
    for(const r of refs){
      if(r.kind!=='대학'||!r.title.endsWith('대학교'))continue;
      const shorthand=compact(r.title).slice(0,-2);
      if(shorthand.length>=3&&q.includes(shorthand))exact.push(r);
    }
  }
  const prior=ctx.focus.flatMap(id=>refs.filter(r=>r.source_id===id));
  const terms=tags(q).filter(t=>!['학과','전공','진로','준비','학습','활동','대학','비교','계획','시작','질문','공부','멘토','과제','등록금'].includes(t));
  const candidates=refs.flatMap(r=>{
    const title=compact(r.title);
    const matches=terms.filter(t=>title.includes(t)||r.subject===t).length;
    const related=r.kind==='학과'?hints.filter(t=>title.includes(t)).length:0;
    const relevance=matches*12+related*4;
    return relevance?[{r,relevance}]:[];
  }).sort((a,b)=>b.relevance-a.relevance).map(x=>x.r);
  const eligible=(r:T)=>{
    if(intent==='학자금')return ['장학','교육비','대외활동','공모전','봉사','복지','진로체험','멘토링'].includes(r.kind);
    if(intent==='등록금')return r.kind==='대학'&&(!('tuition' in r)||r.tuition===true);
    if(intent==='진로 탐색'&&q.includes('직업'))return r.kind==='직업'||r.kind==='사례';
    if(intent==='진로 탐색'&&q.includes('대학'))return r.kind==='대학';
    if(intent==='전공 비교')return r.kind==='학과'||r.kind==='사례';
    if(intent==='학습 계획')return r.kind==='학습자료';
    return !['지역집계','대학'].includes(r.kind);
  };
  const group=(rows:T[])=>rows.filter(eligible);
  if(group(exact).length){
    const selected=group(exact);
    return selected.filter(r=>!selected.some(other=>other.title!==r.title&&compact(other.title).includes(compact(r.title))&&!q.replace(compact(other.title),'').includes(compact(r.title))))
      .sort((a,b)=>q.indexOf(compact(a.title))-q.indexOf(compact(b.title)));
  }
  if(intent==='등록금')return /[가-힣]{2,}대학교/.test(question)?[]:group(prior);
  if(intent==='학자금')return group(refs).sort((a,b)=>Number(candidates.includes(b))-Number(candidates.includes(a)));
  if(group(candidates).length)return group(candidates);
  if(/대신|말고|아니라/.test(question)||(/(?:^|\s)[가-힣]{2,}(?:학과|학부|대학교)/.test(question)&&!exact.length))return [];
  if(group(prior).length){
    const pick=/첫|앞/.test(q)?0:/두번|두번째|뒤/.test(q)?1:/세번/.test(q)?2:-1;
    const chosen=group(prior)[pick];
    if(chosen)return [chosen];
    if(/다른|다음후보/.test(q))return group(refs).filter(r=>!ctx.focus.includes(r.source_id)&&(score.get(r.source_id)??0)>0);
    return group(prior);
  }
  return group(refs).filter(r=>(score.get(r.source_id)??0)>0||r.kind==='사례').sort((a,b)=>(score.get(b.source_id)??0)-(score.get(a.source_id)??0));
}

function route(item:Item){
  const value=encodeURIComponent(item.title);
  if(item.kind==='학과')return {href:'/roadmap?major='+value,label:'이 학과로 계획 세우기'};
  if(item.kind==='대학')return {href:'/roadmap?school='+value,label:'목표 학교로 설정'};
  if(item.kind==='학습자료')return {href:'/analysis?resource='+item.id+'&subject='+encodeURIComponent(item.subject??'')+'#materials',label:'학습 자료 열기'};
  if(item.deadline||item.eligibility)return {href:'/support/'+item.id,label:'공고 확인'};
  return {href:'/roadmap',label:'계획 세우기'};
}
function fee(item:Item){
  if(item.tuition===undefined)return item.reason;
  const [part,decimal]=item.tuition.split('.');
  const amount=part.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(decimal?'.'+decimal:'');
  return item.year+'년 연간 평균등록금 '+amount+'원'+(Number(item.tuition)===0?' (면제 여부 미확인)':'');
}
function practice(text:string){
  if(/개발|컴퓨터|코딩|소프트웨어|프로그래밍/.test(text))return '자주 쓰는 앱에서 불편한 기능을 하나 고르세요. 사용자가 누르는 순서를 적고 바꿀 화면을 그려 보세요.';
  if(/영상|디자인|미술|그림/.test(text))return '학교 행사 안내문을 골라 가장 중요한 내용이 먼저 보이게 다시 배치해 보세요.';
  if(/간호|의학|보건/.test(text))return '보건 분야에서 궁금한 일을 하나 고르고, 그 일을 하는 사람에게 묻고 싶은 질문을 적어 보세요.';
  if(/기계|로봇|공학/.test(text))return '주변의 도구를 하나 고르고 힘이 어디서 어떻게 전달되는지 그림으로 설명해 보세요.';
  return '최근에 시간 가는 줄 모르고 했던 일을 떠올려 보세요. 무엇을 만들거나 알아낼 때 가장 재미있었나요?';
}

export function counselReply(result:RecommendationResult,input:AiConsultationInput,goal:string,guidance?:Guidance){
  const intent=motive(input.question,input.dialogue?.previous);
  const all=[...result.majors,...result.universities,...result.careers,...result.opportunities,...result.content,...result.roadmap];
  const cards=result.selected_ids.slice(0,3).flatMap(id=>{
    const source=result.evidence.find(e=>e.source_id===id);
    const item=all.find(i=>i.source_ids.includes(id));
    if(!source||!item)return [];
    const fact=item.fieldMention?'학자금 자료에 언급된 학과입니다. 대학별 개설 여부는 입학처 확인이 필요합니다.':
      item.kind==='대학'?fee(item):item.deadline?[item.benefit,item.deadline].filter(Boolean).join(' · '):item.reason;
    return [{id,title:item.title,fact,source,...route(item),example:item.exampleId}];
  });
  const topic=cards[0]?.title||goal;
  const names=cards.map(r=>r.title).join(', ');
  const subject=['수학','국어','영어','과학'].find(s=>input.question.includes(s))??
    (input.math_score!==undefined&&input.language_score!==undefined?(input.math_score<=input.language_score?'수학':'국어'):
      input.math_score!==undefined?'수학':input.language_score!==undefined?'국어':'');
  const score=subject==='수학'?input.math_score:subject==='국어'?input.language_score:undefined;
  let message='',next='',link='/recommendations',action='관련 학과 살펴보기';
  let suggestions=['두 전공을 비교해 줘','처음 해 볼 활동은?','관련 장학금은?'];
  switch(intent){
    case '등록금':{
      message=cards.length?'대학 전체의 연간 평균 금액입니다. 학과별 실제 납부액과는 차이가 있을 수 있습니다.':'비교할 학교의 정식 이름을 입력하세요. 학교별 평균등록금을 찾아볼 수 있습니다.';
      next='입학 후 필요한 학자금도 함께 살펴볼까요?';
      const fees=cards.map(c=>result.universities.find(u=>u.id===c.id)).filter((x):x is Item=>!!x&&!!x.tuition);
      if(fees.length){
        const sameYear=fees.every(u=>u.year===fees[0].year&&Number(u.tuition)>0);
        const values=fees.map(u=>Number(u.tuition));
        const difference=fees.length>1&&sameYear?'최고·최저 차이는 '+(Math.max(...values)-Math.min(...values)).toLocaleString('ko-KR',{maximumFractionDigits:6})+'원입니다.':'';
        message=fees.map(u=>u.title+' · '+fee(u)).join('\n')+'\n'+(difference||'학과별 납부액은 다를 수 있습니다.');
      }
      link='/recommendations?view=schools'+fees.map(u=>'&compare='+encodeURIComponent(u.id)).join('');
      action='대학별 등록금 비교';suggestions=['대학 장학금 찾아줘','진학 면접 준비 방법은?'];break;
    }
    case '학자금':{
      const category=/대외활동|봉사|공모전|멘토링|진로체험/.exec(input.question)?.[0];
      const college=/대학|진학 후/.test(input.question);
      const scope=college?'college':'school';
      link='/support?scope='+scope+(category?'&category='+encodeURIComponent(category):'&current=1');
      message=cards.length?'프로필과 모집 조건이 일치하는 공고입니다. 신청 전 기관에서 자격을 확인하세요.':
        '현재 학년과 지역으로 신청 자격까지 확인된 공고가 없습니다. '+(category?'관련 활동비를 지원한 장학금의 모집 이력을 볼 수 있습니다.':'모집 기간 안에 있는 학자금부터 살펴보고 거주지와 성적 조건을 확인하세요.');
      action=category?category+' 관련 지원 보기':(college?'대학':'초·중·고')+' 학자금 보기';
      next='지금 필요한 지원은 학비인가요, 체험 활동 비용인가요?';suggestions=['대학 장학금','대외활동 지원','등록금 비교'];break;
    }
    case '멘토 찾기':
      message=subject?subject+' 수업에서 혼자 해결하기 어려웠던 문제를 하나 준비하세요.':'도움이 필요한 과목과 가능한 시간을 정하면 신청할 멘토를 좁힐 수 있습니다.';
      next='어떤 과목을 같이 공부하고 싶나요?';link='/mentors'+(subject?'?subject='+encodeURIComponent(subject):'');action='멘토와 가능 시간 보기';suggestions=['수학 멘토','영어 멘토','국어 멘토'];break;
    case '학습 계획':
      message=(score!==undefined?subject+' 최근 기록은 '+score+'점입니다. ':'')+(subject?
        (score!==undefined&&score>=80?subject+'에서 맞힌 문제 하나의 조건을 바꿔 다시 풀어 보세요.':
         subject+'에서 막혔던 문제를 하나 고르세요. 해설을 덮고 다시 푼 뒤 처음 막힌 부분을 한 줄로 기록하세요.'):'먼저 공부할 과목을 골라 주세요. 최근에 푼 문제나 성적 기록이 있으면 함께 볼 수 있습니다.');
      next='혼자 복습할까요, 멘토와 함께 풀까요?';link='/analysis#practice';action='풀이 기록 남기기';suggestions=subject?[subject+' 멘토 찾기','다음 활동은?']:['수학 공부 계획','국어 공부 계획','영어 공부 계획'];break;
    case '면접 준비':
      message='“왜 이 분야를 선택했나요?”에 답해 보세요. '+(topic?'‘'+topic+'’에 관심을 갖게 된 ':'')+'계기와 직접 해 본 일, 배운 점을 차례로 연결하면 좋습니다.';
      next='가장 먼저 떠오르는 경험은 무엇인가요?';link='/resumes';action='내 활동 이력 보기';suggestions=['해 볼 활동 추천','멘토와 면접 준비'];break;
    case '다음 활동':
      message=(cards.length?'‘'+topic+'’ 탐색\n':'')+practice(topic+' '+input.question);next='완성한 뒤 어떤 점을 바꿨는지 설명할 수 있나요?';
      link=cards[0]?.href??'/roadmap';action='로드맵으로 이어가기';suggestions=['이 전공의 학습 계획','면접에서는 어떻게 설명할까?'];break;
    default:
      message=names?(intent==='전공 비교'&&cards.length>1?
        names+' 중에서 고르려면 각 학과의 첫 학기 과목과 졸업 작품을 비교해 보세요. 학과 이름만으로 배우는 내용까지 판단하기는 어렵습니다.':
        '관심 분야로 찾은 '+(cards[0].source.kind==='직업'?'직업은 ':cards[0].source.kind==='대학'?'대학은 ':'전공은 ')+names+'입니다. '+practice(topic)):
        '현재 자료에서 연결되는 전공을 찾지 못했습니다. 좋아하는 과목이나 가장 재미있게 해 본 일을 알려 주세요.';
      next=cards.length>1?'어느 쪽을 먼저 알아볼까요?':cards.length?'직접 해 볼 활동을 정해 볼까요?':'';
      if(cards.length>1)suggestions=[...cards.slice(0,2).map(c=>c.title+'부터 알아볼래'),'두 전공을 비교해 줘'];
      else if(!cards.length)suggestions=['코딩이 재미있어','그림과 디자인을 좋아해','기계에 관심 있어'];
      break;
  }
  if(guidance&&cards.length){message=(intent==='등록금'||intent==='학자금'?message+'\n':'')+guidance.action;next=guidance.follow_up}
  const generated=!!guidance&&cards.length>0;
  if(result.funding?.length){
    message=(cards.length?message+'\n':'')+'미심사 참고 자료는 과거 모집 이력입니다. 현재 모집 여부와 신청 자격은 운영기관 확인이 필요합니다.';
    link=link.replace('&current=1','');
  }
  return {intent,message,next,action,link,suggestions,cards,funding:result.funding,generated,unavailable:result.status==='unavailable',
    focus:cards.map(c=>c.id),request_id:result.request_id};
}
export type CounselReply=ReturnType<typeof counselReply>;
