import {parseEnv} from 'node:util';
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const strict=process.argv.includes('--live');
const file=!process.argv.includes('--example')&&existsSync('.env.local')?'.env.local':'.env.example';
let x;
try{x={...parseEnv(readFileSync(file,'utf8'))}}
catch{console.error('환경 파일 형식을 확인하세요.');process.exit(1)}
const spec=parseEnv(readFileSync('.env.example','utf8'));
for(const k of Object.keys(process.env))if(Object.hasOwn(spec,k)||k.startsWith('NEXT_PUBLIC_'))x[k]=process.env[k];
const has=k=>!!x[k]?.trim()&&!/^(YOUR_|CHANGE_ME|example_|<)/i.test(x[k]);
const url=(k,ws=false)=>{try{const u=new URL(x[k]);return !!u.hostname&&!u.username&&!u.password&&(u.protocol===(ws?'wss:':'https:')||(['localhost','127.0.0.1'].includes(u.hostname)&&u.protocol===(ws?'ws:':'http:')))}catch{return false}};
let bad=0,missing=0;
const err=s=>{console.error('[오류] '+s);bad++};
console.log('환경 점검 · 값과 키는 출력하지 않음 · 외부 호출 없음');
if(file!=='.env.local'&&!strict&&!process.argv.includes('--example'))console.log('npm run setup으로 .env.local을 만드세요.');
if(!['live','demo'].includes(x.APP_MODE))err('APP_MODE = live / demo');
const policy=x.IDENTITY_POLICY??'production';
if(!['production','test_only'].includes(policy))err('IDENTITY_POLICY = production / test_only');
if(policy==='test_only'){
 if(x.APP_MODE!=='live'||process.env.VERCEL_ENV==='production')err('test_only는 분리된 시험용 live 프로젝트에서만 사용하세요.');
 console.log('[확인] 전용 시험 DB·LiveKit 프로젝트와 사전 등록된 시험 계정만 사용하세요. 실사용자 혼용은 금지합니다.');
}
const previewMock=x.PREVIEW_MOCK_IDENTITY==='on';
if(!['off','on',''].includes(x.PREVIEW_MOCK_IDENTITY??''))err('PREVIEW_MOCK_IDENTITY는 on 또는 off로 설정하세요.');
if(previewMock){
 if(x.APP_MODE!=='live'||policy!=='test_only'||x.ISOLATED_TEST!=='confirmed')err('모의 인증은 격리된 test_only에서만 사용하세요.');
 if(process.env.VERCEL!=='1'||process.env.VERCEL_ENV!=='preview'||(process.env.VERCEL_TARGET_ENV??'preview')!=='preview')err('모의 인증 설정은 Vercel Preview 전용입니다.');
 if(!x.TEST_SUPABASE_URL||x.TEST_SUPABASE_URL!==x.NEXT_PUBLIC_SUPABASE_URL||!x.TEST_LIVEKIT_URL||x.TEST_LIVEKIT_URL!==x.LIVEKIT_URL)err('시험용 Supabase 및 LiveKit 주소의 일치 여부를 확인하세요.');
 if(!/^[a-f0-9]{64}$/.test(x.PREVIEW_MOCK_KEY??''))err('PREVIEW_MOCK_KEY 설정을 확인하세요.');
}
if(x.APP_MODE==='live'&&!previewMock&&x.PORTONE_APPROVED!=='yes')console.log('[확인] PORTONE_APPROVED 승인 전에는 휴대폰 본인인증이 시작되지 않습니다.');
if(!['off','live'].includes(x.AI_MODE))err('AI_MODE = live / off');
if(!['on','off'].includes(x.APP_PROMPT_LOGGING))err('APP_PROMPT_LOGGING = on / off');
if(!url('APP_URL'))err('APP_URL을 확인하세요.');
for(const k of Object.keys(x)){
 if(k.startsWith('NEXT_PUBLIC_')&&has(k)&&!['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'].includes(k))err('허용 목록 외 공개 변수가 설정됨. 비밀 키 공개 여부를 점검하세요.');
}
const pub=x.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||'';
if(pub&&!/^sb_publishable_[a-zA-Z0-9_-]+$/.test(pub))err('Supabase 공개 칸에는 sb_publishable_ 형식만 사용하세요.');
if(has('NEXT_PUBLIC_SUPABASE_URL')&&!url('NEXT_PUBLIC_SUPABASE_URL'))err('Supabase URL 형식');
if(has('LIVEKIT_URL')&&!url('LIVEKIT_URL',true))err('LiveKit URL은 wss:// 형식을 사용하세요.');
if(!Number.isFinite(+x.APP_AI_BUDGET_USD)||+x.APP_AI_BUDGET_USD<0)err('APP_AI_BUDGET_USD는 0 이상이어야 합니다.');
function group(name,keys,required=false){
 const absent=keys.filter(k=>!has(k));
 console.log('['+(absent.length?'미설정':'값 있음')+'] '+name+(absent.length?' · '+absent.join(', '):''));
 if(absent.length&&required)missing++;
}
group('Supabase',['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'],strict||x.APP_MODE==='live');
group('계정 복구 서명·본인인증 기록',['SUPABASE_SECRET_KEY'],strict||x.APP_MODE==='live');
group('앱 AI',['APP_OPENROUTER_API_KEY','APP_CHAT_MODEL','APP_EMBEDDING_MODEL'],strict||x.AI_MODE==='live');
group('화상 수업',['LIVEKIT_URL','LIVEKIT_API_KEY','LIVEKIT_API_SECRET'],strict);
group('외부 본인인증',['PORTONE_STORE_ID','PORTONE_CHANNEL_KEY','PORTONE_API_SECRET'],strict&&policy==='production');
group('선택 · 커리어넷',['CAREERNET_API_KEY']);group('선택 · 공공데이터포털',['DATA_GO_KR_SERVICE_KEY']);
if(strict&&x.APP_MODE!=='live')err('실연동 점검은 APP_MODE=live에서 진행하세요.');
if(strict&&x.AI_MODE!=='live')err('실연동 점검에서 서비스 AI가 꺼져 있습니다.');
if(x.AI_MODE==='live'&&!(+x.APP_AI_BUDGET_USD>0))err('허용된 앱 예산을 확인하세요. 0은 실호출 차단 설정입니다.');
if(x.AI_MODE==='live'){
 const rates=['APP_CHAT_INPUT_USD_PER_MILLION','APP_CHAT_OUTPUT_USD_PER_MILLION','APP_EMBEDDING_USD_PER_MILLION'];
 group('앱 AI 예약·정산',['SUPABASE_SECRET_KEY','APP_AI_BUDGET_ID',...rates],true);
 if(x.APP_AI_APPROVED!=='yes'||+x.APP_AI_BUDGET_USD>1e8||rates.some(k=>!Number.isFinite(+x[k])||+x[k]<=0))err('승인 여부와 공용 예산·모델 단가 상한을 확인하세요.');
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x.APP_AI_BUDGET_ID??''))err('APP_AI_BUDGET_ID는 예산 행 UUID여야 합니다.');
 if(x.APP_CHAT_MODEL!=='openai/gpt-5.4-mini'||x.APP_EMBEDDING_MODEL!=='openai/text-embedding-3-small')err('허용 모델을 확인하세요.');
 if(x.APP_PROMPT_LOGGING==='on'&&policy!=='test_only')err('합성 전용 격리 시험만 프롬프트 기록을 허용합니다.');
}
if(x.APP_MODE==='demo'&&x.AI_MODE==='live')err('demo에서는 AI_MODE=off로 설정하세요.');
if(!existsSync('node_modules/next/package.json'))err('먼저 npm ci로 설치하세요.');
console.log('모드 · '+(x.APP_MODE==='live'?'실연동':'가상 시험')+' / AI '+(x.AI_MODE==='live'?'사용 설정':'꺼짐')+' · 키 유효성, 권한, 잔액은 실제 연결 시 별도 검증');
if(bad||missing)process.exitCode=1;
