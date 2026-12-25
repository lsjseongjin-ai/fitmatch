// Runs against the disposable Supabase CLI + production Next app. Synthetic accounts only.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { sampleModels } from "../lib/pants/catalog.ts";
import { verifyApprovedShopLink } from "./verify-consumer-journey.mjs";
import { verifySellerTable } from "./verify-seller-table.mjs";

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
// Seed approved synthetic catalog in the explicitly local disposable database.
const dbUrl=new URL(status.DB_URL);
assert.equal(dbUrl.hostname,"127.0.0.1");
assert.equal(dbUrl.port,"54322");
assert.equal(dbUrl.pathname,"/postgres");
const admin=new pg.Client({connectionString:dbUrl.href});
const model=sampleModels.find(x=>x.name==="Basic Straight Denim");
const cm=sampleModels.find(x=>x.name==="데일리 팬츠").options[0].measurements;
const mapping={waist:"waist_flat_width",hip:"hip_flat_width",thigh:"thigh_flat_width",rise:"rise",hem:"hem_flat_width",length:"pants_length"};
const brand=randomUUID(),product=randomUUID(),variant=randomUUID(),source=randomUUID();
const password=randomBytes(24).toString("hex");
try{
  await admin.connect();
  await admin.query("insert into fitmatch.brands(id,name) values($1,$2)",[brand,model.brand]);
  await admin.query("insert into fitmatch.products(id,brand_id,category,model_name,publication_state) values($1,$2,'pants',$3,'published')",[product,brand,model.name]);
  await admin.query("insert into fitmatch.product_variants(id,product_id,category,variant_key) values($1,$2,'pants','account-fixture')",[variant,product]);
  await admin.query("insert into fitmatch.sources(id,provider,kind,verification_status,store_permission,reuse_permission,display_permission,permission_evidence,checked_at) values($1,'Fixture','external_lookup','verified','allowed','allowed','allowed','synthetic only',now())",[source]);
  for(const option of model.options){
    const size=randomUUID(),set=randomUUID(),binding=randomUUID();
    await admin.query("insert into fitmatch.product_sizes(id,variant_id,category,size_key,size_label) values($1,$2,'pants',$3,$3)",[size,variant,option.sizeLabel]);
    await admin.query("insert into fitmatch.measurement_sets(id,size_id,category,source_id,candidate_id,product_url,table_version,protocol_version,original_unit,retrieved_at,verification_status) values($1,$2,'pants',$3,'fixture','https://example.invalid/denim','v1','garment-v1','cm',now(),'verified')",[set,size,source]);
    for(const [k,value] of Object.entries(option.measurements))
      await admin.query("insert into fitmatch.measurement_values(measurement_set_id,category,protocol_version,measurement_key,method,raw_label,raw_unit,raw_value) values($1,'pants','garment-v1',$2,$3,$2,'cm',$4)",[set,mapping[k],["rise","length"].includes(k)?"linear_length":"flat_width",value]);
    await admin.query("insert into fitmatch.verified_bindings(id,measurement_set_id,evidence) values($1,$2,'fixture')",[binding,set]);
    assert.equal((await admin.query("select fitmatch.publish_size($1,$2,null,'fixture',true) as result",[size,binding])).rows[0].result,"published");
  }
  await admin.query("create role fitmatch_account_reader_test login password '"+password+"'; grant fitmatch_recommendation_reader to fitmatch_account_reader_test;");
}finally{await admin.end();}
const readerUrl="postgresql://fitmatch_account_reader_test:"+password+"@127.0.0.1:54322/postgres?sslmode=disable";
const child=spawn(process.execPath,[join(root,"node_modules/next/dist/bin/next"),"start","--hostname","127.0.0.1","--port",String(port)],{
  cwd:root,env:{...process.env,FITMATCH_ACCOUNT_PILOT_ORIGIN:origin,FITMATCH_ACCOUNT_PILOT_KEY:key,FITMATCH_RECOMMENDATION_DATABASE_URL:readerUrl},stdio:["ignore","ignore","ignore"]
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
  const referenceSave=(account,itemId=saved.id,confirmed=true,expected=200)=>post({action:"reference_save",expectedUserId:account.id,id:itemId,measurementsCm:cm,confirmed},account.cookie,origin,expected);
  const referenceGet=(account,itemId=null)=>post({action:"reference_get",expectedUserId:account.id,id:itemId},account.cookie);
  await referenceSave(a,saved.id,false,400);
  await referenceSave(b,saved.id,true,404);
  assert.equal((await referenceSave(a)).data.saved,true);
  assert.deepEqual((await referenceGet(a)).data.reference.measurements_cm,cm);
  assert.equal((await referenceGet(b,saved.id)).data.reference,null);
  assert.equal((await referenceGet(b)).data.reference,null);
  await post({action:"reference_remove",expectedUserId:b.id,id:saved.id},b.cookie,origin,404);

  assert.equal((await post({action:"delete",expectedUserId:b.id,id:saved.id},b.cookie)).data.deleted,false);
  await post({action:"list",expectedUserId:a.id,offset:0},b.cookie,origin,409);
  assert.equal((await post({action:"delete",expectedUserId:a.id,id:saved.id},a.cookie)).data.deleted,true);
  assert.equal((await save(a)).data.rows[0].result,"deleted");
  assert.equal((await referenceGet(a)).data.reference,null);
  console.log("PASS actual account personal reference consent, isolation and deletion cascade");
  assert.equal((await list(a)).data.items.length,0);
  // Seller center uses the same verified account and organization-scoped RPCs.
  const viewer=await login(), organizationId=randomUUID(), sellerKey="seller-"+randomUUID();
  const sellerAdmin=new pg.Client({connectionString:dbUrl.href});
  try{
    await sellerAdmin.connect();
    await sellerAdmin.query("insert into fitmatch.seller_organizations(id,name,feed_key) values($1,'Synthetic seller', $2)",[organizationId,sellerKey]);
    await sellerAdmin.query("insert into fitmatch.seller_memberships(organization_id,user_id,role) values($1,$2,'owner'),($1,$3,'viewer')",[organizationId,a.id,viewer.id]);
  }finally{await sellerAdmin.end();}
  const sellerCsv="seller_id,product_id,brand,product_name,audience,pants_type,size,price_krw,waist_cm,hip_cm,thigh_cm,rise_cm,hem_cm,length_cm\n"+sellerKey+",test-jeans,Fixture,Seller draft denim,women,denim,27,59000,35,46,29,29,21,99";
  const sellerSubmit=(account,confirmed=true,expected=200)=>post({action:"seller_submit",expectedUserId:account.id,organizationId,feedKey:sellerKey,csv:sellerCsv,confirmed},account.cookie,origin,expected);
  const orgs=await post({action:"seller_organizations",expectedUserId:a.id,offset:0},a.cookie);
  assert.equal(orgs.data.organizations[0].organization_id,organizationId);
  assert.equal(orgs.data.organizations[0].role,"owner");
  await sellerSubmit(a,false,400);
  const draftReceipt=(await sellerSubmit(a)).data.receipt;
  assert.equal(draftReceipt.result,"inserted");
  assert.deepEqual((await sellerSubmit(a)).data.receipt,{...draftReceipt,result:"unchanged"});
  await sellerSubmit(viewer,true,403);
  await sellerSubmit(b,true,403);
  const sellerList=account=>post({action:"seller_list",expectedUserId:account.id,organizationId,offset:0},account.cookie,origin,account.id===b.id?403:200);
  assert.equal((await sellerList(viewer)).data.drafts[0].draft_id,draftReceipt.draft_id);
  await sellerList(b);
  const sellerGet=(account,expected)=>post({action:"seller_get",expectedUserId:account.id,organizationId,draftId:draftReceipt.draft_id},account.cookie,origin,expected);
  assert.equal((await sellerGet(viewer,200)).data.draft.products[0].sizes[0].measurements.waist,35);
  await sellerGet(b,403);
  const sellerVerify=new pg.Client({connectionString:dbUrl.href});
  try{
    await sellerVerify.connect();
    assert.equal((await sellerVerify.query("select count(*)::int as n from fitmatch.recommendation_rows where model_name='Seller draft denim'")).rows[0].n,0);
  }finally{await sellerVerify.end();}
  console.log("PASS actual seller RPCs: owner consent, idempotency, viewer read-only, outsider isolation and draft not published");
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
    await page.getByLabel("구매 사이즈",{exact:true}).selectOption({label:"28"});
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
    await page.getByRole("button",{name:"개인 실측 확인·설정"}).waitFor();
    await page.reload({waitUntil:"networkidle"});
    await page.getByRole("button",{name:"개인 실측 확인·설정"}).waitFor();
    assert.equal(await page.evaluate(()=>localStorage.getItem("fitmatch-my-fit:v1")),original);
    assert.equal(await page.evaluate(()=>document.cookie.includes("fitmatch_account_pilot")),false);
    await page.getByRole("button",{name:"개인 실측 확인·설정"}).click();
    const editor=page.getByRole("region",{name:"개인 바지 실측 편집"});
    const labels={waist:"허리 단면",hip:"엉덩이 단면",thigh:"허벅지 단면",rise:"밑위",hem:"밑단 단면",length:"총장"};
    for(const [k,v] of Object.entries(cm))await editor.getByLabel(labels[k]+" (cm)").fill(String(v));
    assert.equal(await editor.getByRole("button",{name:"실측 저장 및 기준 설정"}).isDisabled(),true);
    await editor.getByRole("checkbox").check();
    await editor.getByRole("button",{name:"실측 저장 및 기준 설정"}).click();
    await editor.getByText("계정 추천 기준으로 저장했습니다.").waitFor();
    // Separate browser context, intentionally without previous local data.
    const device=await browser.newPage({viewport:{width:390,height:844}});
    device.setDefaultTimeout(20000);
    await device.goto(origin+"/my-fit/account",{waitUntil:"networkidle"});
    assert.equal(await device.evaluate(()=>localStorage.getItem("fitmatch-my-fit:v1")),null);
    await device.getByLabel("이메일").fill(cred.email);
    await device.getByLabel("비밀번호").fill(cred.password);
    await device.getByRole("button",{name:"로그인",exact:true}).click();
    await device.getByText(cred.email,{exact:true}).waitFor();
    await device.getByRole("link",{name:"맞춤 상품 찾기",exact:true}).click();
    await device.waitForURL("**/fit-search");
    const payloads=[];
    device.on("request",req=>{if(req.url().endsWith("/api/recommendations")&&req.method()==="POST")payloads.push(req.postDataJSON());});
    await device.getByRole("button",{name:"계정 기준 옷 불러오기",exact:true}).click();
    await device.getByText(/비교 기준: 계정의 개인 확인 실측/).waitFor();
    await device.getByRole("button",{name:"맞춤 상품 찾기",exact:true}).click();
    await device.locator(".sc-score:visible").waitFor();
    assert.equal(await device.locator(".sc-size:visible").textContent(),"27");
    assert.equal(await device.locator(".sc-score:visible").textContent(),"96점");
    assert.deepEqual(payloads[0],{mode:"search",measurementsCm:cm});
    await device.getByRole("link",{name:"이 상품 사이즈별 비교"}).click();
    await device.waitForURL("**/size-check?variant=*");
    const check=device.getByRole("region",{name:"서버 사이즈 비교"});
    await check.getByText("이전 검색의 기준 실측을 가져왔습니다.",{exact:false}).waitFor();
    await check.getByText(/비교 기준: 계정의 개인 확인 실측/).waitFor();
    await check.getByRole("button",{name:"사이즈 비교",exact:true}).click();
    await check.locator(".sc-score").waitFor();
    assert.equal(await check.locator(".sc-size").textContent(),"27");
    assert.equal(await check.locator(".sc-score").textContent(),"96점");
    assert.deepEqual(payloads.at(-1),{mode:"size_check",variantId:variant,measurementsCm:cm});
    // Add this synthetic account to the test organization and exercise direct registration.
    const addBrowserSeller=new pg.Client({connectionString:dbUrl.href});
    try{
      await addBrowserSeller.connect();
      const found=await addBrowserSeller.query("select id from auth.users where email=$1",[cred.email]);
      assert.equal(found.rows.length,1);
      await addBrowserSeller.query("insert into fitmatch.seller_memberships(organization_id,user_id,role) values($1,$2,'editor')",[organizationId,found.rows[0].id]);
    }finally{await addBrowserSeller.end();}
    await device.goto(origin+"/seller/center",{waitUntil:"networkidle"});
    await device.getByLabel("판매 조직").selectOption(organizationId);
    await device.getByLabel("상품 ID").fill("manual-01");
    await device.getByLabel("브랜드",{exact:true}).fill("Fixture");
    await device.getByLabel("상품명",{exact:true}).fill("Manual test denim");
    const approvedShopUrl="https://www.anais.co.kr/shop/shopdetail.html?branduid=98765432";
    await device.getByLabel("상품 URL (선택)").fill(approvedShopUrl+"&utm_source=private-marker");
    await device.getByLabel("상품 URL (선택)").blur();
    assert.equal(await device.getByLabel("상품 URL (선택)").inputValue(),approvedShopUrl);
    await verifySellerTable(device);
    await device.getByLabel("사이즈",{exact:true}).fill("27");
    await device.getByLabel("가격 (원)").fill("59000");
    for(const [k,v] of Object.entries(cm))await device.getByLabel(labels[k]+" (cm)").fill(String(v));
    await device.getByRole("button",{name:"실측 미리보기"}).click();
    assert.equal(await device.getByRole("button",{name:"비공개 초안 저장"}).isDisabled(),true);
    await device.getByRole("checkbox",{name:/비공개 초안으로 저장/}).check();
    await device.getByRole("button",{name:"비공개 초안 저장"}).click();
    await device.getByText(/비공개 초안을 저장했습니다/).waitFor();
    await device.reload({waitUntil:"networkidle"});
    await device.getByLabel("판매 조직").selectOption(organizationId);
    await device.getByRole("button",{name:"실측 확인"}).first().click();
    await device.getByText("Fixture · Manual test denim",{exact:true}).waitFor();
    assert.equal(await device.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
    console.log("PASS actual Supabase + mobile Chromium seller direct registration, consent, private draft restore");
    // Real account review: seller requests, a separately assigned reviewer approves.
    // Locate the batch from its visible detail and control; prior fixture is also present.
    const batch=device.locator("li").filter({has:device.getByText("Fixture · Manual test denim",{exact:true})}).filter({has:device.getByRole("button",{name:"검토 요청",exact:true})}).first();
    device.once("dialog",dialog=>dialog.accept());
    await batch.getByRole("button",{name:"검토 요청",exact:true}).click();
    await device.getByText(/검토를 요청했습니다/).waitFor();
    await post({action:"review_queue",expectedUserId:viewer.id,offset:0},viewer.cookie,origin,403);
    const reviewerAdmin=new pg.Client({connectionString:dbUrl.href});
    try{await reviewerAdmin.connect();await reviewerAdmin.query("insert into fitmatch.catalog_reviewers(user_id) values($1)",[b.id]);}
    finally{await reviewerAdmin.end();}
    const reviewer=await browser.newPage({viewport:{width:390,height:844}});
    await reviewer.context().addCookies([{name:"fitmatch_account_pilot",value:b.cookie.split("=")[1],domain:"127.0.0.1",path:"/api/account",httpOnly:true,sameSite:"Strict"}]);
    await reviewer.goto(origin+"/seller/review",{waitUntil:"networkidle"});
    await reviewer.getByRole("button",{name:"초안 검토"}).click();
    await reviewer.getByText("Fixture · Manual test denim",{exact:true}).waitFor();
    await reviewer.getByLabel("상품 식별·실측표 확인 근거").fill("Synthetic fixture verified");
    await reviewer.getByLabel("저장·재사용·표시 권한 확인 근거").fill("Synthetic use only");
    assert.equal(await reviewer.getByRole("button",{name:"승인 및 공개",exact:true}).isDisabled(),true);
    await reviewer.getByRole("checkbox").check();
    await reviewer.getByRole("button",{name:"승인 및 공개",exact:true}).click();
    await reviewer.getByText("승인된 실측을 공개 추천에 반영했습니다.").waitFor();
    const publication=new pg.Client({connectionString:dbUrl.href});
    try{
      await publication.connect();
      const published=await publication.query("select variant_id, size_id, product_url, size_label, normalized_cm from fitmatch.recommendation_rows where model_name='Manual test denim' and measurement_key='waist_flat_width'");
      assert.equal(published.rows.length,1);assert.equal(published.rows[0].size_label,"27");assert.equal(Number(published.rows[0].normalized_cm),cm.waist);assert.equal(published.rows[0].product_url,approvedShopUrl);
      const response=await fetch(origin+"/api/recommendations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:"size_check",variantId:published.rows[0].variant_id,measurementsCm:cm})});
      assert.equal(response.status,200);assert.ok((await response.text()).includes("Manual test denim"));
      await verifyApprovedShopLink({browser,baseUrl:origin,variantId:published.rows[0].variant_id,sizeId:published.rows[0].size_id,waist:cm.waist,desktop:approvedShopUrl,mobile:"https://anais.co.kr/m/product.html?branduid=98765432",productName:"Manual test denim"});
    }finally{await publication.end();}
    // Seller and reviewer controls affect the same public read snapshot.
    const managedDb=new pg.Client({connectionString:dbUrl.href});
    let managedVariant;
    try{await managedDb.connect();managedVariant=(await managedDb.query("select variant_id from fitmatch.recommendation_rows where model_name='Manual test denim' limit 1")).rows[0].variant_id;}
    finally{await managedDb.end();}
    async function publicCheck(status,price){
      const r=await fetch(origin+"/api/recommendations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:"size_check",variantId:managedVariant,measurementsCm:cm})});
      assert.equal(r.status,status);if(price!==undefined)assert.equal((await r.json()).results[0].product.priceKrw,price);
    }
    async function saveManaged(tab){
      await tab.getByLabel("변경 사유").fill("Synthetic operations test");
      await tab.getByRole("checkbox").check();
      await tab.getByRole("button",{name:"변경 저장"}).click();
      await tab.getByText("변경이 저장되었습니다.").waitFor();
    }
    await device.goto(origin+"/seller/manage",{waitUntil:"networkidle"});
    await device.getByLabel("판매 조직").selectOption(organizationId);
    const managedCard=device.locator("article").filter({hasText:"Manual test denim"});
    await managedCard.getByRole("button",{name:"가격·재고 수정"}).click();
    await managedCard.getByLabel("가격(원)").fill("49000");
    await managedCard.getByLabel("재고",{exact:true}).selectOption("sold_out");
    await saveManaged(device);await publicCheck(404);
    await managedCard.getByRole("button",{name:"가격·재고 수정"}).click();
    await managedCard.getByLabel("재고",{exact:true}).selectOption("in_stock");
    await saveManaged(device);await publicCheck(200,49000);
    await managedCard.getByRole("button",{name:"판매 중단",exact:true}).click();
    await saveManaged(device);await publicCheck(404);
    await reviewer.goto(origin+"/seller/operations",{waitUntil:"networkidle"});
    const reviewerCard=reviewer.locator("article").filter({hasText:"Manual test denim"});
    await reviewerCard.getByRole("button",{name:"관리자 차단",exact:true}).click();
    await saveManaged(reviewer);
    await device.getByRole("button",{name:"새로고침"}).click();
    await managedCard.getByRole("button",{name:"판매 재개",exact:true}).click();
    await saveManaged(device);await publicCheck(404);
    await reviewer.getByRole("button",{name:"새로고침"}).click();
    await reviewerCard.getByRole("button",{name:"관리자 차단 해제",exact:true}).click();
    await saveManaged(reviewer);await publicCheck(200,49000);
    assert.equal(await device.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
    console.log("PASS actual seller operations: price, stock, pause, independent reviewer hold and public read");
    await reviewer.close();
    console.log("PASS actual seller review browser: request, forbidden viewer, distinct reviewer confirmation and public recommendation");
    await device.close();
    console.log("PASS separate mobile browser account reference restored and both actual DB recommendation results match 27/96, measurements-only payload");
    await page.getByRole("button",{name:"로그아웃"}).click();
    await page.getByRole("button",{name:"로그인",exact:true}).waitFor();
    assert.equal(await page.getByRole("button",{name:"개인 실측 확인·설정"}).count(),0);
    console.log("PASS mobile Chromium: local wardrobe → test account signup/login → selected consent import → refresh → logout, original local bytes preserved");
  }
}finally{
  if(browser)await browser.close();
  if(child.exitCode===null&&child.signalCode===null){const exited=new Promise(done=>child.once("exit",done));child.kill("SIGTERM");await Promise.race([exited,delay(3000)]);if(child.exitCode===null&&child.signalCode===null){child.kill("SIGKILL");await exited;}}
}
