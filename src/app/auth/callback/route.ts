import {cookies} from 'next/headers';
import {config} from '@/server/config';
import {recoveryTicket} from '@/server/recovery';
import {client} from '@/server/live-auth';
import {requirePreview} from '@/server/preview';
import {home} from '@/lib/account';
export const runtime='nodejs';
export async function GET(req:Request){
  const params=new URL(req.url).searchParams;
  const settings=config(req);
  if(settings.mode!=='live')return new Response(null,{status:404});
  const go=(path:string)=>new Response(null,{status:303,headers:{Location:settings.origin+path,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
  try{
    const db=await client(settings);
    const code=params.get('code');
    if(!code)return go('/login?error=auth');
    const {data,error}=await db.auth.exchangeCodeForSession(code);
    const {data:{user}}=await db.auth.getUser();
    if(error||!user)return go('/login?error=auth');
    if(settings.policy==='test_only'){
      try{await requirePreview(db)}catch{await db.auth.signOut({scope:'local'});return go('/login?error=auth')}
    }
    if(params.get('flow')==='reset'&&'redirectType' in data&&data.redirectType==='recovery'&&data.session){
      const ticket=recoveryTicket(user.id,data.session.access_token,process.env.SUPABASE_SECRET_KEY);
      (await cookies()).set('eeon_recovery',ticket,{path:'/',httpOnly:true,secure:settings.origin.startsWith('https:'),sameSite:'strict',maxAge:600});
      return go('/reset-password?new=1');
    }
    if(params.get('flow')==='find')return go('/find-id?confirmed=1');
    const {data:member,error:failure}=await db.from('profiles').select('role').eq('user_id',user.id).eq('environment',settings.policy).maybeSingle();
    if(failure)return go('/login?error=auth');
    return go(member?home(member.role)+'?welcome=1':'/signup?enroll=1');
  }catch{return go('/login?error=auth')}
}