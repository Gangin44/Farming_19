'use client';
import {useEffect,useRef,useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {Plus} from 'lucide-react';
import {api,Form,Row,useTask} from '@/components/ui';
import {useLoad,value} from '@/components/data';
import {boards,type Thread} from '@/lib/social';
import {koreaTime} from '@/lib/contracts';
function Write({item,board,close}:{item?:Thread;board:string;close:(ok:boolean)=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const d=ref.current;d?.showModal();return ()=>d?.close()},[]);
 return <dialog ref={ref} aria-labelledby="writeTitle" onCancel={()=>close(false)}><div className="sectionHead"><h2 id="writeTitle">{item?'게시글 수정':'게시글 쓰기'}</h2><button className="textAction" onClick={()=>close(false)}>닫기</button></div>
  <p>이름, 학교, 연락처와 상담 내용은 적지 마세요.</p>
  <Form label={item?'수정 저장':'게시글 등록'} submit={async f=>{
   await api('posts'+(item?'/'+item.post_id:''),{board:value(f,'board'),title:value(f,'title'),body:value(f,'body')},item?'PATCH':'POST');close(true);
  }}>
   <label>게시판<select name="board" defaultValue={item?.board||board||boards[0]}>{boards.map(k=><option key={k}>{k}</option>)}</select></label>
   <label>제목<input name="title" required maxLength={100} defaultValue={item?.title}/></label>
   <label>내용<textarea name="body" required maxLength={2000} defaultValue={item?.body}/></label>
  </Form></dialog>;
}
function ReportButton({target}:{target:object}){
 const [sent,mark]=useState(false);
 return sent?<p role="status">신고 접수 완료</p>:<details><summary>신고</summary>
  <Form label="신고 접수" submit={async f=>{await api('flags',{...target,reason:value(f,'reason')});mark(true)}}>
    <label>신고 사유<input name="reason" required maxLength={100}/></label>
  </Form></details>;
}
function Conversation({item:p,edit,reload,opened}:{item:Thread;edit:()=>void;reload:()=>void;opened:boolean}){
 const task=useTask(),url='posts/'+p.post_id;
 const [revision,next]=useState(0);
 return <details className="entry thread" open={opened} id={'post-'+p.post_id}>
  <summary><strong>{p.title}</strong><small>{p.board} · {p.mine?'내 글':p.alias} · 답변 {p.comments.length} · 공감 {p.reactions}</small></summary>
  <p>{koreaTime(p.created_at)}</p><p className="postBody">{p.body}</p>
  <div className="choices"><button disabled={task.busy} aria-pressed={p.reacted} onClick={()=>task.run(async()=>{await api(url+'/reactions',{},p.reacted?'DELETE':'PUT');reload()})}>{p.reacted?'공감 취소':'공감하기'}</button>
  {p.mine&&<><button onClick={edit}>수정</button><button onClick={()=>task.run(async()=>{if(confirm('이 글을 삭제할까요?')){await api(url,{},'DELETE');reload()}})}>삭제</button></>}</div>
  {!p.mine&&<ReportButton target={{post_id:p.post_id}}/>}{task.status}
  {p.comments.map(r=><article className="reply" key={r.comment_id}><small>{r.mine?'내 답변':r.alias}</small><p>{r.body}</p>{!r.mine&&<ReportButton target={{comment_id:r.comment_id}}/>}</article>)}
  <Form key={revision} label="답변 등록" submit={async f=>{await api(url+'/comments',{body:value(f,'body')});next(n=>n+1);reload()}}>
   <label>답변<textarea name="body" required maxLength={2000}/></label></Form>
 </details>;
}
export function Community({mentor}:{mentor:boolean}){
 const [board,filter]=useState(''),[write,compose]=useState<Thread|'new'>();
 const id=useSearchParams().get('id');
 const {data,status,reload}=useLoad<{items:Thread[];popular:Thread[];total_reactions:number}>('posts?board='+encodeURIComponent(board),undefined,12000);
 const button=useRef<HTMLButtonElement>(null);
 function open(pid:string){
   const el=document.getElementById('post-'+pid) as HTMLDetailsElement|null;
   if(el){el.open=true;el.querySelector('summary')?.focus();el.scrollIntoView({block:'start'})}
 }
 useEffect(()=>{if(id&&document.getElementById('post-'+id)&&!location.hash){open(id);history.replaceState(null,'',location.pathname+location.search+'#post-'+id)}},[id,data]);
 return <><div className="filters boardTabs">{['',...boards].map(k=><button key={k} aria-pressed={k===board} onClick={()=>filter(k)}>{k||'전체'}</button>)}</div>
 <div className="columns board"><div>{status}
  {data&&<><h2>게시글 {data.items.length}개</h2>
   {data.items.map(p=><Conversation key={p.post_id} item={p} opened={p.post_id===id} edit={()=>compose(p)} reload={reload}/>)}
   {!data.items.length&&<p>첫 질문이나 정보를 남겨보세요.</p>}</>}
 </div><aside>
  <Row href={mentor?'/mentor/requests':'/mentors'}>{mentor?'학생의 멘토링 신청 확인':'과목과 시간에 맞는 멘토 찾기'}</Row>
  <h2>인기 게시글</h2><p>공감 순 · 동점일 때는 최신 글부터</p>
  {data?.popular.map(p=><button key={p.post_id} className="row" onClick={()=>open(p.post_id)}>{p.title}<span>공감 {p.reactions}</span></button>)}
  {data&&!data.popular.length&&<p>아직 공감받은 글이 없어요.</p>}
 </aside></div>
 <div className="boardActions"><Row href={mentor?'/mentor':'/home'}>홈으로 돌아가기</Row>
 <button ref={button} className="compose primary" aria-label="커뮤니티 글쓰기" onClick={()=>compose('new')}><Plus aria-hidden/></button></div>
 {write&&<Write item={write==='new'?undefined:write} board={board} close={ok=>{compose(undefined);if(ok){filter('');reload()}button.current?.focus()}}/>}
 </>;
}
