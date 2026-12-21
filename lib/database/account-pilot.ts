// Local-only account pilot. No service-role key, refresh token, or production endpoint.
import { handleSellerAction, sellerActions } from "./seller-center";
import type { LegacyWardrobeRow } from "./wardrobe-import";
import { parsePersonalCm, parsePersonalReference } from "./account-reference";

export type AccountConfig = { origin: string; key: string };
export type AccountUser = { id: string; email: string };
export type AccountItem = {id:string;input_kind:"name"|"url";input_text:string;purchased_size_label:string;created_at:string};
const api="http://127.0.0.1:54321";
const cookieName="fitmatch_account_pilot";
const limit=512*1024;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const jwt=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const only=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const str=(v:unknown,max:number):v is string=>typeof v==="string"&&v.length>0&&v.length<=max;
const id=(v:unknown):v is string=>typeof v==="string"&&uuid.test(v);

export function accountConfig(env:Record<string,string|undefined>):AccountConfig|null {
  const origin=env.FITMATCH_ACCOUNT_PILOT_ORIGIN,key=env.FITMATCH_ACCOUNT_PILOT_KEY;
  if(!origin||!key||key.length>4096)return null;
  try {
    const u=new URL(origin);
    if(u.origin!==origin||u.protocol!=="http:"||u.hostname!=="127.0.0.1"||!u.port)return null;
    if(!key.startsWith("sb_publishable_")){
      if(!jwt.test(key))return null;
      const claims:unknown=JSON.parse(Buffer.from(key.split(".")[1],"base64url").toString());
      if(!record(claims)||claims.role!=="anon")return null;
    }
    return {origin,key};
  }catch{return null;}
}
const json=(body:unknown,status=200,cookie?:string)=>Response.json(body,{status,headers:{
  "Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...(cookie?{"Set-Cookie":cookie}:{})
}});
const fail=(reason:string,status:number,cookie?:string)=>json({ok:false,reason},status,cookie);
const success=(data:object={},cookie?:string)=>json({ok:true,...data},200,cookie);
const clearCookie=cookieName+"=; Path=/api/account; HttpOnly; SameSite=Strict; Max-Age=0";
function getToken(req:Request){
  const values=(req.headers.get("cookie")??"").split(";").map(x=>x.trim()).filter(x=>x.startsWith(cookieName+"="));
  const token=values.length===1?values[0].slice(cookieName.length+1):"";
  return token.length<=3500&&jwt.test(token)?token:null;
}
async function readBody(req:Request):Promise<unknown>{
  if(req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")throw Error("type");
  const reader=req.body?.getReader();if(!reader)throw Error("body");
  let total=0,body="";const decoder=new TextDecoder("utf-8",{fatal:true});
  try{
    while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;
      if(total>limit){await reader.cancel();throw Error("limit");}body+=decoder.decode(value,{stream:true});}
    return JSON.parse(body+decoder.decode());
  }finally{reader.releaseLock();}
}
type Upstream=(path:string,options:RequestInit)=>Promise<Response>;
function getUser(v:unknown):AccountUser|null{
  return record(v)&&id(v.id)&&str(v.email,320)?{id:v.id,email:v.email}:null;
}
function item(v:unknown):v is AccountItem {
  return record(v)&&id(v.id)&&(v.input_kind==="name"||v.input_kind==="url")&&str(v.input_text,1000)&&str(v.purchased_size_label,100)&&str(v.created_at,100);
}
function importRow(v:unknown):v is LegacyWardrobeRow {
  return record(v)&&only(v,["legacy_key","legacy_id","input_kind","input_text","purchased_size_label"])&&
    (v.legacy_key==="my-fit-v1"||v.legacy_key==="confirmed-references-v1")&&
    str(v.legacy_id,128)&&/^[A-Za-z0-9_-]+$/.test(v.legacy_id)&&(v.input_kind==="name"||v.input_kind==="url")&&str(v.input_text,1000)&&str(v.purchased_size_label,100);
}
const rowKey=(v:{legacy_key:string;legacy_id:string})=>JSON.stringify([v.legacy_key,v.legacy_id]);

export async function handleAccountRequest(req:Request,config:AccountConfig|null,upstream:Upstream=(path,opts)=>fetch(api+path,opts)):Promise<Response>{
  if(!config)return fail("unavailable",503);
  if(req.method!=="POST"||req.headers.get("origin")!==config.origin)return fail("invalid_origin",403);
  let payload:unknown;try{payload=await readBody(req);}catch{return fail("invalid_request",400);}
  if(!record(payload)||typeof payload.action!=="string")return fail("invalid_request",400);
  const call=async(path:string,token?:string,body?:object)=>{
    const response=await upstream(path,{method:body===undefined?"GET":"POST",headers:{
      apikey:config.key,...(token?{Authorization:"Bearer "+token}:{}),...(body!==undefined?{"Content-Type":"application/json"}:{})
    },...(body!==undefined?{body:JSON.stringify(body)}:{}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
    let data:unknown=null;try{data=await response.json();}catch{/* no body */}
    return {status:response.status,ok:response.ok,data};
  };
  try{
    const action=payload.action;
    if(action==="signup"||action==="login"){
      if(!only(payload,["action","email","password"])||!str(payload.email,320)||!/^\S+@\S+\.\S+$/.test(payload.email)||!str(payload.password,128)||payload.password.length<8)return fail("invalid_credentials",400);
      const auth=await call(action==="signup"?"/auth/v1/signup":"/auth/v1/token?grant_type=password",undefined,{email:payload.email,password:payload.password});
      if(!auth.ok)return fail(auth.status===429?"rate_limited":auth.status>=500?"unavailable":"auth_failed",auth.status===429?429:auth.status>=500?503:400);
      // Signup deliberately does not establish a session; explicit login is required.
      if(action==="signup")return success({signedUp:true},clearCookie);
      if(!record(auth.data)||!str(auth.data.access_token,3500)||!jwt.test(auth.data.access_token)||typeof auth.data.expires_in!=="number"||!Number.isFinite(auth.data.expires_in)||auth.data.expires_in<1)return fail("unavailable",503);
      const token=auth.data.access_token;
      const verified=await call("/auth/v1/user",token);
      const user=verified.ok?getUser(verified.data):null;
      if(!user)return fail("auth_failed",401);
      const maxAge=Math.min(3600,Math.floor(auth.data.expires_in));
      return success({user},cookieName+"="+token+"; Path=/api/account; HttpOnly; SameSite=Strict; Max-Age="+maxAge);
    }
    if(action==="logout"){
      if(!only(payload,["action"]))return fail("invalid_request",400);
      // Revoke the provider session when reachable; always remove the browser cookie.
      const token=getToken(req);
      if(token){try{await call("/auth/v1/logout?scope=local",token,{});}catch{/* local sign-out still succeeds */}}
      return success({},clearCookie);
    }
    if(!["session","list","import","delete","reference_get","reference_save","reference_activate","reference_remove",...sellerActions].includes(action))return fail("invalid_request",400);
    const token=getToken(req);if(!token)return fail("signed_out",401,clearCookie);
    const verified=await call("/auth/v1/user",token);
    if(!verified.ok)return verified.status===401||verified.status===403?fail("signed_out",401,clearCookie):fail("unavailable",503);
    const user=getUser(verified.data);if(!user)return fail("unavailable",503);
    if(action==="session")return only(payload,["action"])?success({user}):fail("invalid_request",400);
    // An account ID is a concurrency guard only, never a source of authorization.
    if(payload.expectedUserId!==user.id)return fail("account_changed",409);
    if(sellerActions.some(value=>value===action)){
      const result=await handleSellerAction(payload,(name,args)=>call("/rest/v1/rpc/"+name,token,args));
      return json(result.body,result.status);
    }
    if(action==="reference_get"){
      if(!only(payload,["action","expectedUserId","id"])||(payload.id!==null&&!id(payload.id)))return fail("invalid_request",400);
      const result=await call("/rest/v1/rpc/fitmatch_get_personal_reference",token,{p_id:payload.id});
      if(!result.ok||!Array.isArray(result.data)||result.data.length>1)return fail("unavailable",503);
      if(!result.data.length)return success({reference:null});
      const reference=parsePersonalReference(result.data[0]);
      if(!reference||(payload.id===null?!reference.is_active:reference.wardrobe_item_id!==payload.id))return fail("unavailable",503);
      return success({reference});
    }
    if(action==="reference_save"){
      if(!only(payload,["action","expectedUserId","id","measurementsCm","confirmed"])||!id(payload.id)||payload.confirmed!==true)return fail("invalid_request",400);
      const cm=parsePersonalCm(payload.measurementsCm);
      if(!cm)return fail("invalid_request",400);
      const result=await call("/rest/v1/rpc/fitmatch_save_personal_reference",token,{p_id:payload.id,p_measurements_cm:cm,p_confirmed:true});
      if(!result.ok||typeof result.data!=="boolean")return fail("unavailable",503);
      return result.data?success({saved:true}):fail("not_found",404);
    }
    if(action==="reference_activate"||action==="reference_remove"){
      if(!only(payload,["action","expectedUserId","id"])||!id(payload.id))return fail("invalid_request",400);
      const result=await call(action==="reference_activate"?"/rest/v1/rpc/fitmatch_activate_personal_reference":"/rest/v1/rpc/fitmatch_remove_personal_reference",token,{p_id:payload.id});
      if(!result.ok||typeof result.data!=="boolean")return fail("unavailable",503);
      return result.data?success({changed:true}):fail("not_found",404);
    }
    if(action==="list"){
      if(!only(payload,["action","expectedUserId","offset"])||typeof payload.offset!=="number"||!Number.isInteger(payload.offset)||payload.offset<0||payload.offset>100000)return fail("invalid_request",400);
      const result=await call("/rest/v1/rpc/fitmatch_list_wardrobe",token,{p_offset:payload.offset});
      if(!result.ok||!Array.isArray(result.data)||result.data.length>101||!result.data.every(item))return fail("unavailable",503);
      return success({items:result.data.slice(0,100).map(({id,input_kind,input_text,purchased_size_label,created_at})=>({id,input_kind,input_text,purchased_size_label,created_at})),hasMore:result.data.length===101});
    }
    if(action==="delete"){
      if(!only(payload,["action","expectedUserId","id"])||!id(payload.id))return fail("invalid_request",400);
      const result=await call("/rest/v1/rpc/fitmatch_delete_wardrobe",token,{p_id:payload.id});
      return result.ok&&typeof result.data==="boolean"?success({deleted:result.data}):fail("unavailable",503);
    }
    if(!only(payload,["action","expectedUserId","items","confirmed"])||payload.confirmed!==true||!Array.isArray(payload.items)||payload.items.length<1||payload.items.length>200||!payload.items.every(importRow)||new Set(payload.items.map(rowKey)).size!==payload.items.length)return fail("invalid_request",400);
    const result=await call("/rest/v1/rpc/fitmatch_import_wardrobe",token,{p_items:payload.items,p_confirmed:true});
    if(!result.ok)return fail(result.status===400?"invalid_request":"unavailable",result.status===400?400:503);
    const requested=new Set(payload.items.map(rowKey));
    if(!Array.isArray(result.data)||result.data.length!==requested.size)return fail("unavailable",503);
    const rows=[];
    for(const row of result.data){
      if(!record(row)||typeof row.legacy_key!=="string"||typeof row.legacy_id!=="string"||!requested.delete(rowKey({legacy_key:row.legacy_key,legacy_id:row.legacy_id}))||!["inserted","unchanged","conflict","deleted"].includes(String(row.result)))return fail("unavailable",503);
      rows.push({legacy_key:row.legacy_key,legacy_id:row.legacy_id,result:row.result});
    }
    return success({rows});
  }catch{return fail("unavailable",503);}
}
