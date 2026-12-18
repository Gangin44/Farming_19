import 'server-only';
import {AccessToken} from 'livekit-server-sdk';
import {Failure,uuid} from '@/lib/contracts';
export async function roomGrant(lid:string,uid:string,ready:boolean,key:string,secret:string){
 if(!ready||!key||!secret)throw new Failure('forbidden');
 const token=new AccessToken(key,secret,{identity:uuid.parse(uid),ttl:60});
 token.addGrant({roomJoin:true,room:'lesson-'+uuid.parse(lid),canPublish:true,canSubscribe:true,canPublishData:false,roomRecord:false});
 return token.toJwt();
}
