// Runs against the disposable Supabase CLI + production Next app. Synthetic accounts only.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const status=JSON.parse(execFileSync("supabase",["status","-o","json"],{encoding:"utf8"}));
const api=new URL(status.API_URL);
assert.equal(api.origin,"http://127.0.0.1:54321");
const key=status.PUBLISHABLE_KEY||status.ANON_KEY;
assert.ok(key);
const net=createServer();
await new Promise((done,fail)=>{net.once("error",fail);net.listen(0,"127.0.0.1",done);});
const port=net.address().port;
await new Promise(done=>net.close(done));
const origin="http://127.0.0.1:"+port;
const root=fileURLToPath(new URL("..",import.meta.url));
const child=spawn(process.execPath,[join(root,"node_modules/next/dist/bin/next"),"start","--hostname","127.0.0.1","--port",String(port)],{
  cwd:root,env:{...process.env,FITMATCH_ACCOUNT_PILOT_ORIGIN:origin,FITMATCH_ACCOUNT_PILOT_KEY:key},stdio:["ignore","ignore","ignore"]
});
let browser;
const credentials=()=>({email:"fit-account-"+randomUUID()+"@example.invalid",password:randomBytes(24).toString("hex")});
async function post(body,cookie,requestOrigin=origin,expected=200){
  const response=await fetch(origin+"/api/account",{method:"POST",headers:{"Content-Type":"application/json",Origin:requestOrigin,...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const data=await response.json();assert.equal(response.status,expected,JSON.stringify(data));
  assert.equal(response.headers.get("cache-control"),"no-store");
  assert.equal("access_token" in data,false);assert.equal("refresh_token" in data,false);
  return {data,cookie:response.headers.get("set-cookie")};
}
async function login(){
  const cred=credentials();
  await post({action:"signup",...cred});
  const signed=await post({action:"login",...cred});
  assert.ok(signed.data.user.id);assert.match(signed.cookie,/HttpOnly; SameSite=Strict/);
  return {id:signed.data.user.id,cookie:signed.cookie.split(";")[0]};
}
try {
  for(let i=0;i<100;i++){
    if(child.exitCode!==null)throw Error("Next exited");
    try{if((await fetch(origin+"/my-fit/account")).ok)break;}catch{/* wait */}
    await delay(100);
    if(i===99)throw Error("Next not ready");
  }
  await post({action:"session"},undefined,origin,401);
  await post({action:"session"},undefined,"https://unrelated.invalid",403);
  const a=await login(),b=await login();
  assert.notEqual(a.id,b.id);
  const row={legacy_key:"my-fit-v1",legacy_id:"same",input_kind:"name",input_text:"Test denim A",purchased_size_label:"27"};
  const save=(account,items=[row],confirmed=true,expected=200)=>post({action:"import",expectedUserId:account.id,items,confirmed},account.cookie,origin,expected);
  const list=account=>post({action:"list",expectedUserId:account.id,offset:0},account.cookie);
  await save(a,[row],false,400);
  assert.equal((await save(a)).data.rows[0].result,"inserted");
  assert.equal((await save(a)).data.rows[0].result,"unchanged");
  assert.equal((await save(a,[{...row,input_text:"Changed"}])).data.rows[0].result,"conflict");
  assert.equal((await list(a)).data.items.length,1);
  assert.deepEqual((await list(b)).data.items,[]);
  const saved=(await list(a)).data.items[0];
  assert.equal(saved.input_text,row.input_text);
  assert.equal((await post({action:"delete",expectedUserId:b.id,id:saved.id},b.cookie)).data.deleted,false);
  await post({action:"list",expectedUserId:a.id,offset:0},b.cookie,origin,409);
  assert.equal((await post({action:"delete",expectedUserId:a.id,id:saved.id},a.cookie)).data.deleted,true);
  assert.equal((await save(a)).data.rows[0].result,"deleted");
  assert.equal((await list(a)).data.items.length,0);
  const signout=await post({action:"logout"},a.cookie);
  assert.match(signout.cookie,/Max-Age=0/);
  const anon=await fetch(api.origin+"/rest/v1/rpc/fitmatch_list_wardrobe",{method:"POST",headers:{apikey:key,"Content-Type":"application/json"},body:JSON.stringify({p_offset:0})});
  assert.ok([401,403].includes(anon.status),"anonymous RPC denied");
  console.log("PASS production Next account API: signup, login, consent, idempotency, conflicts, owner isolation, delete, logout and anonymous RPC denial");
  if(process.argv[2]){
    const require=createRequire(resolve(process.argv[2],"package.json"));
    const {default:binary}=await import(pathToFileURL(require.resolve("@sparticuz/chromium")).href);
    const pw=await import(pathToFileURL(require.resolve("playwright-core")).href);
    browser=await (pw.chromium??pw.default.chromium).launch({executablePath:await binary.executablePath(),args:binary.args.filter(arg=>arg!=="--disable-web-security"),headless:true});
    const page=await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(20000);
    await page.goto(origin+"/my-fit",{waitUntil:"networkidle"});
    await page.getByLabel("브랜드·상품명 또는 상품 URL").fill("데일리 팬츠");
    await page.getByRole("button",{name:"검색",exact:true}).click();
    await page.getByRole("radio",{name:/루프웨어 데일리 팬츠/}).check();
    await page.getByLabel("구매 사이즈").selectOption({label:"28"});
    await page.getByRole("button",{name:"옷장에 추가"}).click();
    await page.getByRole("status").filter({hasText:"MY FIT 옷장에 추가했습니다."}).waitFor();
    const original=await page.evaluate(()=>localStorage.getItem("fitmatch-my-fit:v1"));
    await page.getByRole("link",{name:"계정 옷장",exact:true}).click();
    await page.waitForURL("**/my-fit/account");
    const cred=credentials();
    await page.getByLabel("이메일").fill(cred.email);
    await page.getByLabel("비밀번호").fill(cred.password);
    const signupResponse=page.waitForResponse(r=>r.url()===origin+"/api/account"&&r.request().method()==="POST"&&r.request().postDataJSON()?.action==="signup");
    await page.getByRole("button",{name:"테스트 계정 가입"}).click();
    const signupResult=await signupResponse;
    const signupBody=await signupResult.json();
    assert.equal(signupBody.ok,true,"browser signup: "+signupResult.status()+" "+String(signupBody.reason??""));
    await page.getByText(/가입 요청을 완료했습니다/).waitFor();
    await page.getByLabel("비밀번호").fill(cred.password);
    await page.getByRole("button",{name:"로그인",exact:true}).click();
    await page.getByText(cred.email,{exact:true}).waitFor();
    await page.getByRole("button",{name:"옮길 옷 미리보기"}).click();
    await page.getByRole("checkbox",{name:/데일리 팬츠/}).check();
    assert.equal(await page.getByRole("button",{name:"선택한 옷 저장"}).isDisabled(),true);
    await page.getByRole("checkbox",{name:/현재 로그인한 계정/}).check();
    await page.getByRole("button",{name:"선택한 옷 저장"}).click();
    await page.getByText("추가 완료",{exact:true}).waitFor();
    await page.getByText(/실측 미연결/).waitFor();
    await page.reload({waitUntil:"networkidle"});
    await page.getByText(/실측 미연결/).waitFor();
    assert.equal(await page.evaluate(()=>localStorage.getItem("fitmatch-my-fit:v1")),original);
    assert.equal(await page.evaluate(()=>document.cookie.includes("fitmatch_account_pilot")),false);
    await page.getByRole("button",{name:"로그아웃"}).click();
    await page.getByRole("button",{name:"로그인",exact:true}).waitFor();
    assert.equal(await page.getByText(/실측 미연결/).count(),0);
    console.log("PASS mobile Chromium: local wardrobe → test account signup/login → selected consent import → refresh → logout, original local bytes preserved");
  }
}finally{
  if(browser)await browser.close();
  if(child.exitCode===null&&child.signalCode===null){const exited=new Promise(done=>child.once("exit",done));child.kill("SIGTERM");await Promise.race([exited,delay(3000)]);if(child.exitCode===null&&child.signalCode===null){child.kill("SIGKILL");await exited;}}
}
