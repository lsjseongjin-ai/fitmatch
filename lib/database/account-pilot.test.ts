import assert from "node:assert/strict";
import { test } from "node:test";
import { accountConfig, handleAccountRequest } from "./account-pilot";
const config={origin:"http://127.0.0.1:3000",key:"sb_publishable_fixture"};
const id="10000000-0000-0000-0000-000000000001";
const user={id,email:"a@example.invalid"};
const token="aaa.bbb.ccc";
const item={legacy_key:"my-fit-v1",legacy_id:"one",input_kind:"name",input_text:"My jeans",purchased_size_label:"27"};
const req=(body:object,opts:{origin?:string;cookie?:string}={})=>new Request(config.origin+"/api/account",{method:"POST",headers:{"Content-Type":"application/json",Origin:opts.origin??config.origin,...(opts.cookie?{Cookie:opts.cookie}:{})},body:JSON.stringify(body)});
const cookie="fitmatch_account_pilot="+token;
const res=(value:unknown,status=200)=>Response.json(value,{status});
test("pilot configuration is disabled by default; rejects remote origins and secret keys",()=>{
  assert.equal(accountConfig({}),null);
  assert.equal(accountConfig({FITMATCH_ACCOUNT_PILOT_ORIGIN:"https://example.com",FITMATCH_ACCOUNT_PILOT_KEY:config.key}),null);
  assert.equal(accountConfig({FITMATCH_ACCOUNT_PILOT_ORIGIN:config.origin,FITMATCH_ACCOUNT_PILOT_KEY:"sb_secret_test"}),null);
  assert.deepEqual(accountConfig({FITMATCH_ACCOUNT_PILOT_ORIGIN:config.origin,FITMATCH_ACCOUNT_PILOT_KEY:config.key}),config);
});
test("disabled, CSRF, no cookie and duplicate cookie fail before upstream",async()=>{
  const never=async()=>{assert.fail("upstream should not be reached");};
  assert.equal((await handleAccountRequest(req({action:"session"}),null,never)).status,503);
  assert.equal((await handleAccountRequest(req({action:"session"},{origin:"https://evil.invalid"}),config,never)).status,403);
  assert.equal((await handleAccountRequest(req({action:"session"}),config,never)).status,401);
  assert.equal((await handleAccountRequest(req({action:"session"},{cookie:cookie+"; "+cookie}),config,never)).status,401);
});
test("login verifies actual user, exposes no tokens, sets narrow HttpOnly cookie",async()=>{
  const calls:string[]=[];
  const response=await handleAccountRequest(req({action:"login",email:user.email,password:"fixture-password"}),config,async(path,opts)=>{
    calls.push(path);
    if(path.includes("/token"))return res({access_token:token,refresh_token:"private",expires_in:7200,user:{id:"forged"}});
    assert.equal((opts.headers as Record<string,string>).Authorization,"Bearer "+token);
    return res(user);
  });
  assert.deepEqual(calls,["/auth/v1/token?grant_type=password","/auth/v1/user"]);
  assert.deepEqual(await response.json(),{ok:true,user});
  assert.match(response.headers.get("set-cookie")!,/Path=\/api\/account; HttpOnly; SameSite=Strict; Max-Age=3600/);
  assert.equal(response.headers.get("cache-control"),"no-store");
});
test("import requires matching verified identity, explicit consent and strict metadata",async()=>{
  const calls:string[]=[];
  const upstream=async(path:string,opts:RequestInit)=>{
    calls.push(path);if(path==="/auth/v1/user")return res(user);
    assert.deepEqual(JSON.parse(String(opts.body)),{p_items:[item],p_confirmed:true});
    return res([{legacy_key:item.legacy_key,legacy_id:item.legacy_id,result:"inserted",wardrobe_item_id:id}]);
  };
  const base={action:"import",expectedUserId:id,items:[item],confirmed:true};
  for(const bad of [{...base,expectedUserId:"other"},{...base,confirmed:false},{...base,items:[{...item,owner_id:id}]},{...base,items:[item,item]}]){
    const r=await handleAccountRequest(req(bad,{cookie}),config,upstream);
    assert.ok([400,409].includes(r.status));
  }
  assert.equal(calls.length,4);
  const response=await handleAccountRequest(req(base,{cookie}),config,upstream);
  assert.deepEqual(await response.json(),{ok:true,rows:[{legacy_key:item.legacy_key,legacy_id:item.legacy_id,result:"inserted"}]});
  assert.equal(calls.at(-1),"/rest/v1/rpc/fitmatch_import_wardrobe");
});
test("list strips extra upstream fields, invalid token clears cookie, logout clears even on outage",async()=>{
  const response=await handleAccountRequest(req({action:"list",expectedUserId:id,offset:0},{cookie}),config,async(path)=>{
    return path==="/auth/v1/user"?res(user):res([{id,input_kind:"name",input_text:"Test",purchased_size_label:"27",created_at:"2026-12-21",owner_id:id,internal:"secret"}]);
  });
  assert.deepEqual(await response.json(),{ok:true,items:[{id,input_kind:"name",input_text:"Test",purchased_size_label:"27",created_at:"2026-12-21"}],hasMore:false});
  const expired=await handleAccountRequest(req({action:"session"},{cookie}),config,async()=>res({},401));
  assert.equal(expired.status,401);assert.match(expired.headers.get("set-cookie")!,/Max-Age=0/);
  const logout=await handleAccountRequest(req({action:"logout"},{cookie}),config,async()=>{throw Error("private");});
  assert.equal(logout.status,200);assert.match(logout.headers.get("set-cookie")!,/Max-Age=0/);
});
