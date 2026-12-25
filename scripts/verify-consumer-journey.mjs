// Real browser regression for the consumer journey using a disposable approved catalog.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const reviewDir=process.env.FITMATCH_REVIEW_DIR;
async function capture(page,name,fullPage=false) {
  if (!reviewDir) return;
  await mkdir(reviewDir,{recursive:true});
  await page.screenshot({path:join(reviewDir,name+".png"),fullPage,animations:"disabled"});
}
async function navigate(page,link,path) {
  await page.getByRole("link",{name:link,exact:true}).click();
  await page.waitForURL("**"+path);
  await page.waitForLoadState("networkidle");
}
async function score(page) {
  const result=page.locator(".sc-score:visible");
  await result.waitFor();
  assert.equal(await result.textContent(),"96점");
  assert.equal(await page.locator(".sc-size:visible").textContent(),"27");
  const details=page.locator(".fv-details:visible");
  if(!await details.evaluate(el=>el.open))await details.locator("summary").click();
  assert.equal(await page.locator(".sc-table-row:visible").count(),6);
  return page.locator(".sc-table-row:visible").allTextContents();
}

export async function verifyConsumerJourney({browser,baseUrl}) {
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(15000);
  const errors=[];
  page.on("pageerror",error=>errors.push(String(error)));
  try{
    await page.goto(baseUrl,{waitUntil:"networkidle"});
    await capture(page,"FITMATCH-01-home-mobile");
    if(reviewDir){
      const desktop=await browser.newPage({viewport:{width:1440,height:960}});
      await desktop.goto(baseUrl,{waitUntil:"networkidle"});
      await capture(desktop,"FITMATCH-00-home-desktop");
      await desktop.close();
    }
    await page.locator("header").getByRole("link",{name:"MY FIT",exact:true}).click();
    await page.waitForURL("**/my-fit");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("브랜드·상품명 또는 상품 URL").fill("데일리 팬츠");
    await page.getByRole("button",{name:"검색",exact:true}).click();
    await page.getByRole("radio",{name:/루프웨어 데일리 팬츠/}).check();
    await page.getByLabel("구매 사이즈",{exact:true}).selectOption({label:"28"});
    await page.getByRole("button",{name:"옷장에 추가"}).click();
    await page.getByRole("status").filter({hasText:"MY FIT 옷장에 추가했습니다."}).waitFor();
    await page.reload({waitUntil:"networkidle"});
    const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem("fitmatch-my-fit:v1")));
    assert.equal(stored.entries.length,1);
    await capture(page,"FITMATCH-02-wardrobe",true);
    await navigate(page,"맞춤 상품 검색","/fit-search");
    const region=page.getByRole("region",{name:"서버 맞춤 상품 검색"});
    await region.getByRole("button",{name:"MY FIT 옷장에서 선택"}).click();
    await region.getByText(/비교 기준:.*데일리 팬츠 28.*예시 실측/).waitFor();
    const requests=[];
    page.on("request",req=>{if(req.url().endsWith("/api/recommendations")&&req.method()==="POST")requests.push(req.postDataJSON());});
    await region.getByRole("button",{name:"맞춤 상품 찾기",exact:true}).click();
    const baseline=await score(page);
    await region.getByRole("button",{name:"inch",exact:true}).click();
    assert.equal(await region.getByLabel("허리 단면 (inch)").inputValue(),"13.78");
    await region.getByRole("button",{name:"cm",exact:true}).click();
    assert.equal(await region.getByLabel("허리 단면 (cm)").inputValue(),"35");
    await region.getByRole("button",{name:"맞춤 상품 찾기",exact:true}).click();
    assert.deepEqual(await score(page),baseline);
    assert.deepEqual(requests[0],requests[1]);
    assert.deepEqual(Object.keys(requests[0]).sort(),["measurementsCm","mode"]);
    assert.deepEqual(requests[0].measurementsCm,{waist:35,hip:47,thigh:29,rise:28.5,hem:21,length:99});
    // Simulate a one-off transport failure without changing the database.
    await page.route("**/api/recommendations",route=>route.abort("failed"),{times:1});
    await region.getByRole("button",{name:"맞춤 상품 찾기",exact:true}).click();
    await region.getByRole("alert").filter({hasText:"서버 카탈로그에 연결할 수 없습니다"}).waitFor();
    assert.equal(await region.locator(".sc-score").count(),0);
    await region.getByRole("button",{name:"다시 시도",exact:true}).click();
    assert.deepEqual(await score(page),baseline);
    await capture(page,"FITMATCH-03-fit-search",true);
    await page.getByRole("link",{name:"이 상품 사이즈별 비교"}).click();
    await page.waitForURL("**/size-check?variant=*");
    await page.waitForLoadState("networkidle");
    const check=page.getByRole("region",{name:"서버 사이즈 비교"});
    await check.getByText("이전 검색의 기준 실측을 가져왔습니다.",{exact:false}).waitFor();
    assert.equal(await check.getByLabel("허리 단면 (cm)").inputValue(),"35");
    await check.getByRole("button",{name:"사이즈 비교",exact:true}).click();
    assert.deepEqual(await score(page),baseline);
    assert.deepEqual(Object.keys(requests.at(-1)).sort(),["measurementsCm","mode","variantId"]);
    assert.deepEqual(requests.at(-1).measurementsCm,requests[0].measurementsCm);
    assert.equal(new URL(page.url()).searchParams.size,1);
    assert.equal(await page.evaluate(()=>sessionStorage.length),0);
    await capture(page,"FITMATCH-04-size-check",true);
    // Return to the cached search route, edit, and open the same product.
    // The new snapshot must replace the old selected reference and result.
    await page.locator("header:visible").getByRole("link",{name:"맞춤 상품 검색",exact:true}).click();
    await page.waitForURL("**/fit-search");
    await region.getByLabel("허리 단면 (cm)").fill("36");
    await region.getByRole("button",{name:"맞춤 상품 찾기",exact:true}).click();
    await region.locator(".sc-score:visible").waitFor();
    const edited=requests.at(-1).measurementsCm;
    assert.equal(edited.waist,36);
    await region.getByRole("link",{name:"이 상품 사이즈별 비교"}).click();
    await page.waitForURL("**/size-check?variant=*");
    await check.getByText("이전 검색의 기준 실측을 가져왔습니다.",{exact:false}).waitFor();
    assert.equal(await check.getByLabel("허리 단면 (cm)").inputValue(),"36");
    assert.equal(await check.locator(".sc-score:visible").count(),0);
    await check.getByRole("button",{name:"사이즈 비교",exact:true}).click();
    await check.locator(".sc-score:visible").waitFor();
    assert.deepEqual(requests.at(-1).measurementsCm,edited);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("fitmatch-my-fit:v1")).entries.length),1);
    assert.deepEqual(errors,[]);
    console.log("PASS home → MY FIT saved and restored → server search → size check, single reference, unit invariance, request minimization and retry");
  } finally {await page.close();}

  // A separate fresh browser context tests the confirmed-reference storage path.
  const intake=await browser.newPage({viewport:{width:390,height:844}});
  intake.setDefaultTimeout(15000);
  try{
    await intake.goto(baseUrl+"/my-fit/import",{waitUntil:"networkidle"});
    await intake.getByRole("button",{name:"예시 URL 체험"}).click();
    await intake.getByRole("button",{name:"예시 URL 입력"}).click();
    await intake.getByRole("button",{name:"상품 찾기"}).click();
    await intake.getByLabel("구매 사이즈").selectOption({label:"27"});
    assert.equal(await intake.getByRole("button",{name:"내 옷장에 저장"}).isDisabled(),true);
    await intake.getByRole("button",{name:"사진 · 사이즈표"}).click();
    await intake.getByText("인식된 표 수정 또는 텍스트 직접 가져오기").click();
    const field=intake.getByLabel("인식된 표");
    await field.evaluate(input=>{
      const clipboardData=new DataTransfer();
      clipboardData.setData("text/plain","M : 허리단면 36 힙단면 49 밑위 29 총장 101");
      input.dispatchEvent(new ClipboardEvent("paste",{clipboardData,bubbles:true,cancelable:true}));
    });
    await intake.getByText("36 cm",{exact:true}).waitFor();
    assert.equal(await intake.getByLabel("구매 사이즈").inputValue(),"M");
    assert.equal(await intake.getByRole("button",{name:"내 옷장에 저장"}).isDisabled(),true);
    await field.fill("M : 허리단면 36 힙단명 49 밑위 29 총장 101");
    await intake.getByRole("button",{name:"표 다시 분석"}).click();
    await intake.getByRole("status").filter({hasText:"힙단명"}).waitFor();
    assert.equal(await intake.getByLabel("구매 사이즈").count(),0);
    await field.fill("잘못된 표");
    await intake.getByRole("button",{name:"표 다시 분석"}).click();
    await intake.getByRole("status").waitFor();
    await field.fill("사이즈,허리단면,엉덩이단면,허벅지단면,밑위,밑단단면,총장\n28,35,47,29,28.5,21,99");
    await intake.getByRole("button",{name:"표 다시 분석"}).click();
    await intake.getByLabel("구매 사이즈").selectOption({label:"28"});
    await intake.getByLabel("옷 이름").fill("테스트 기준 팬츠");
    await intake.getByRole("checkbox").check();
    await intake.getByRole("button",{name:"내 옷장에 저장"}).click();
    await intake.getByRole("status").filter({hasText:"옷장에 추가했습니다."}).waitFor();
    await intake.reload({waitUntil:"networkidle"});
    await intake.getByRole("button",{name:"불러오기",exact:true}).click();
    await intake.getByText("테스트 기준 팬츠 · 28",{exact:true}).waitFor();
    await intake.getByRole("button",{name:"검색 기준으로 사용"}).click();
    await intake.getByRole("status").filter({hasText:"기준으로 선택했습니다"}).waitFor();
    await capture(intake,"FITMATCH-05-confirmed-reference",true);
    await navigate(intake,"맞춤 상품 검색 →","/fit-search");
    await intake.getByRole("button",{name:"저장된 핏 불러오기"}).click();
    await intake.getByText(/비교 기준: 저장된 핏 프로필/).waitFor();
    await intake.getByRole("button",{name:"맞춤 상품 찾기",exact:true}).click();
    await score(intake);
    console.log("PASS confirmed table correction, demo save blocked, confirmed reference saved/restored, activated profile and server recommendation");
  }finally{await intake.close();}
}

export async function verifyCatalogReference({browser,baseUrl}) {
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(10000);
  const requests=[];
  page.on("request",req=>{if(req.url().endsWith("/api/recommendations")&&req.method()==="POST")requests.push(req.postDataJSON());});
  try{
    await page.goto(baseUrl+"/my-fit/import",{waitUntil:"networkidle"});
    const query=page.getByLabel("브랜드·상품명 또는 상품 URL",{exact:true});
    const find=page.getByRole("button",{name:"상품 찾기",exact:true});
    const option=page.getByRole("combobox",{name:"구매 사이즈"});
    const save=page.getByRole("button",{name:"이 옷이 잘 맞아요 · 옷장에 저장"});
    await query.fill("https://example.invalid/missing");
    await find.click();
    await page.getByText(/일치하는 상품이 없어요/).waitFor();
    await query.fill("Basic Straight Denim");
    await find.click();
    await option.selectOption({label:"27"});
    await save.waitFor();
    assert.equal(await page.locator("dl dd").count(),6);
    // A removed option must not be persisted from an earlier preview.
    await page.route("**/api/recommendations",route=>route.fulfill({status:404,json:{status:"error",reason:"unknown_product"}}),{times:1});
    await save.click();
    await page.getByText(/저장하지 않았어요/).waitFor();
    assert.equal(await page.evaluate(()=>localStorage.getItem("fitmatch-confirmed-references:v1")),null);
    await query.fill("https://example.invalid/denim");
    await find.click();
    await option.selectOption({label:"27"});
    await save.click();
    await page.getByText(/이 브라우저의 옷장에 추가/).waitFor();
    await save.click();
    await page.getByText(/이미 등록한 사이즈/).waitFor();
    const rows=await page.evaluate(()=>JSON.parse(localStorage.getItem("fitmatch-confirmed-references:v1")));
    assert.equal(rows.length,1);
    assert.equal(rows[0].sizeLabel,"27");
    assert.equal(rows[0].measurementsCm.waist,35);
    assert.equal(rows[0].sourceUrl,"https://example.invalid/denim");
    assert.ok(requests.some(body=>body.mode==="reference"));
    for(const body of requests)assert.deepEqual(Object.keys(body).sort(),body.mode==="catalog"?["mode"]:["mode","sizeId","variantId"]);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.reload({waitUntil:"networkidle"});
    await page.getByRole("button",{name:"불러오기",exact:true}).click();
    await page.getByRole("button",{name:"검색 기준으로 사용"}).click();
    await navigate(page,"맞춤 상품 검색 →","/fit-search");
    for(const name of ["MY FIT 옷장에서 선택","저장된 핏 불러오기"]){
      await page.getByRole("button",{name,exact:true}).click();
      assert.equal(await page.getByLabel("허리 단면 (cm)").inputValue(),"35");
      await page.getByRole("button",{name:"맞춤 상품 찾기",exact:true}).click();
      await page.getByText("기준 옷 외에 비교할 상품이 없어요.").waitFor();
    }
    console.log("PASS approved catalog reference lookup, revocation, deduplication, restore and self-exclusion");
  } finally {await page.close();}
}

export async function verifyShopLink({browser,baseUrl}){
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(10000);
  const requests=[];
  page.on("request",r=>requests.push(r.url()+" "+(r.postData()??"")));
  try{
    await page.goto(baseUrl+"/my-fit/import",{waitUntil:"networkidle"});
    const query=page.getByLabel("브랜드·상품명 또는 상품 URL",{exact:true});
    const find=page.getByRole("button",{name:"상품 찾기",exact:true});
    const desktop="https://www.anais.co.kr/shop/shopdetail.html?branduid=98765432";
    const register=page.getByRole("button",{name:"이 상품의 사이즈표 등록",exact:true});
    await query.fill(desktop+"&branduid=98765431");
    await find.click();
    assert.equal(await register.count(),0);
    await query.fill(desktop+"&utm_source=private-marker#private-marker");
    await find.click();
    await register.click();
    await page.getByLabel("인식된 표").fill("M : 허리단면 36 힙단면 49 밑위 29 총장 101");
    await page.getByRole("button",{name:"표 다시 분석"}).click();
    await page.getByLabel("옷 이름").fill("테스트 데님");
    await page.getByRole("checkbox").check();
    const save=page.getByRole("button",{name:"내 옷장에 저장",exact:true});
    await save.click();
    await page.getByRole("status").filter({hasText:"옷장에 추가했습니다."}).waitFor();
    await page.getByRole("checkbox").check();
    await save.click();
    await page.getByText(/같은 상품과 사이즈가 이미/).waitFor();
    const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem("fitmatch-confirmed-references:v1")));
    assert.equal(stored.length,1);
    assert.equal(stored[0].sourceUrl,desktop);
    await page.reload({waitUntil:"networkidle"});
    await query.fill("https://anais.co.kr/m/product.html?branduid=98765432");
    await find.click();
    await page.getByRole("button",{name:"테스트 데님 · M →"}).click();
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("fitmatch-fit-profile:v1")).measurementsCm.waist),36);
    await query.fill("https://www.morvern.co.kr/shop_view/?idx=98765432");
    await find.click();
    assert.equal(await page.getByRole("button",{name:"테스트 데님 · M →"}).count(),0);
    assert.ok(!requests.some(r=>r.includes("private-marker")||r.includes("98765432")));
    console.log("PASS shop ID, manual table, duplicate guard, mobile reuse, distinct shop and privacy");
  }finally{await page.close();}
}

export async function verifyApprovedShopLink({browser,baseUrl,variantId,sizeId,waist,desktop,mobile,productName}){
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(15000);
  const requests=[];
  page.on("request",r=>{if(r.method()==="POST")requests.push(r.postData()??"");});
  try{
    await page.goto(baseUrl+"/my-fit/import",{waitUntil:"networkidle"});
    const query=page.getByLabel("브랜드·상품명 또는 상품 URL",{exact:true});
    const find=page.getByRole("button",{name:"상품 찾기",exact:true});
    await query.fill(mobile+"&utm_source=private-marker#size");
    await find.click();
    await page.getByLabel("구매 사이즈").selectOption(sizeId);
    await page.getByText(waist+" cm",{exact:true}).first().waitFor();
    assert.equal(await page.getByRole("link",{name:"상품 정보 확인 ↗"}).getAttribute("href"),desktop);
    await page.getByRole("button",{name:"이 옷이 잘 맞아요 · 옷장에 저장"}).click();
    await page.getByText(/이 브라우저의 옷장에 추가했어요/).waitFor();
    const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem("fitmatch-confirmed-references:v1")));
    assert.equal(stored.length,1);assert.equal(stored[0].sourceUrl,desktop);assert.equal(stored[0].variantId,variantId);
    assert.equal(stored[0].source,"url");assert.equal(stored[0].measurementsCm.waist,waist);
    await query.fill(mobile+"&branduid=2");await find.click();
    await page.getByText(/상품 번호를 하나만/).waitFor();
    assert.equal(await page.getByLabel("구매 사이즈").count(),0);
    await page.goto(baseUrl+"/size-check",{waitUntil:"networkidle"});
    await page.getByLabel("브랜드·상품명 또는 등록된 상품 URL").fill(mobile+"&utm_source=private-marker");
    await page.getByRole("button",{name:"검색",exact:true}).click();
    await page.getByRole("heading",{name:"검색 결과 1개"}).waitFor();
    await page.getByRole("button",{name:new RegExp(productName)}).waitFor();
    assert.ok(!requests.some(r=>r.includes("private-marker")||r.includes("branduid")));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
    console.log("PASS approved shop ID mobile lookup, exact selected size, wardrobe persistence, size check, no pasted query transmission");
  }finally{await page.close();}
}
