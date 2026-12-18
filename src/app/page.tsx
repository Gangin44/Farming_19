import {ArrowRight} from 'lucide-react';
import {Illustration} from '@/components/Illustration';
import Link from 'next/link';
export default function Start(){
  return <main className="splash">
    <header><strong className="brand">이어온</strong><Link href="/login">로그인</Link></header>
    <div className="intro"><Illustration/><section>
      <h1>진로 탐색부터<br/><em>멘토 수업까지</em></h1>
      <p>희망 전공과 장학금을 비교하고<br/>수업과 과제를 한곳에서 관리하세요.</p>
      <Link className="primary" href="/onboarding">시작하기 <ArrowRight aria-hidden/></Link>
    </section></div>
  </main>
}
