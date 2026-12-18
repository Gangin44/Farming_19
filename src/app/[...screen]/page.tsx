import {usesPublished} from '@/server/catalog/published.mjs';
import {headers} from 'next/headers';
import {notFound,redirect} from 'next/navigation';
import {Auth} from '@/features/Auth';
import {Workspace} from '@/features/Workspace';
import {config} from '@/server/config';
import {client} from '@/server/live-auth';
import {menus} from '@/lib/navigation';
import {Failure} from '@/lib/contracts';
import type {Store} from '@/server/store';
import Link from 'next/link';
import {uuid} from '@/lib/contracts';

export const runtime='nodejs';
export default async function Screen({params,searchParams}:{params:Promise<{screen:string[]}>,searchParams:Promise<Record<string,string|undefined>>}){
  const page=(await params).screen.join('/'),query=await searchParams;
  const demo=process.env.APP_MODE==='demo'&&!process.env.VERCEL;
  const request=new Request('http://localhost/'+page,{headers:{host:(await headers()).get('host')??''}});
  if(['onboarding','signup','login','reset-password','find-id'].includes(page)){
    let confirmed:string|undefined;
    if(!demo&&page==='find-id'&&query.confirmed==='1'){
      const settings=config(request);
      if(settings.mode==='live')confirmed=(await (await client(settings)).auth.getUser()).data.user?.email;
    }
    return <Auth key={page} page={page} demo={demo} published={usesPublished()} enroll={page==='signup'&&query.enroll==='1'&&!demo} reset={page==='reset-password'&&query.new==='1'} confirmed={confirmed} error={!!query.error}/>;
  }
  let store:Store|undefined,me;
  try{
    const settings=config(request);
    store=settings.mode==='demo'?await (await import('@/server/demo')).demo():await (await import('@/server/live')).live(settings);
    me=await store.account.read();
  }catch(e){
    if(e instanceof Failure&&e.code==='unauthenticated')redirect('/login');
    return <main className="narrow"><h1>연결을 확인해 주세요</h1><Link href="/login">다시 로그인</Link></main>;
  }finally{store?.close?.()}
  const detail=me.role==='student'&&page.startsWith('support/')&&uuid.safeParse(page.slice(8)).success;
  if(!detail&&page!=='identity-return'&&!Object.hasOwn(menus[me.role],page))notFound();
  return <Workspace key={page+me.user_id} page={page} initial={me} published={usesPublished()} welcome={query.welcome==='1'} demo={demo}/>;
}