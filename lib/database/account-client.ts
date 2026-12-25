import type {AccountUser,AccountItem} from "./account-pilot";
import {parsePersonalReference,type PersonalReference} from "./account-reference";
import type { SellerReply } from "./seller-center";
export type AccountReply=SellerReply & {ok:boolean;reason?:string;user?:AccountUser;items?:AccountItem[];hasMore?:boolean;rows?:{legacy_key:string;legacy_id:string;result:string}[];deleted?:boolean;reference?:PersonalReference|null;saved?:boolean;changed?:boolean};
export async function requestAccount(payload:object,signal?:AbortSignal):Promise<AccountReply>{
  try{
    const response=await fetch("/api/account",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal});
    const reply=await response.json() as AccountReply;
    if(!reply||typeof reply.ok!=="boolean"||response.ok!==reply.ok)return {ok:false,reason:"unavailable"};
    if(reply.reference!==undefined&&reply.reference!==null){
      const reference=parsePersonalReference(reply.reference);
      if(!reference)return {ok:false,reason:"unavailable"};
      return {...reply,reference};
    }
    return reply;
  }catch{return {ok:false,reason:"unavailable"};}
}
export async function loadActiveAccountReference(signal?:AbortSignal):Promise<AccountReply>{
  const session=await requestAccount({action:"session"},signal);
  if(!session.ok||!session.user?.id)return session.ok?{ok:false,reason:"unavailable"}:session;
  return requestAccount({action:"reference_get",expectedUserId:session.user.id,id:null},signal);
}
