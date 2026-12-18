import {NextResponse,type NextRequest} from 'next/server';
import {createServerClient} from '@supabase/ssr';
import {config as settingsFor} from './server/config';

// Server Components cannot persist a refreshed SSR session themselves.
export async function proxy(request:NextRequest){
  if(process.env.APP_MODE!=='live')return NextResponse.next();
  let response=NextResponse.next({request});
  try{
    const settings=settingsFor(request);
    if(settings.mode!=='live')return response;
    const db=createServerClient(settings.endpoint,settings.key,{cookies:{
      getAll:()=>request.cookies.getAll(),
      setAll:items=>{
        for(const {name,value} of items)request.cookies.set(name,value);
        response=NextResponse.next({request});
        for(const {name,value,options} of items)response.cookies.set(name,value,{...options,httpOnly:true,sameSite:'lax',secure:settings.origin.startsWith('https:')});
      }
    }});
    await db.auth.getUser();
  }catch{
    // No authorization decision here. Page and API independently require getUser + profiles.
    return NextResponse.next();
  }
  response.headers.set('Cache-Control','private, no-store');
  return response;
}
export const config={matcher:['/((?!api/|auth/callback|_next/|favicon.ico).*)']};