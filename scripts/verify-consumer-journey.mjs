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
    await intake.getByRole("button",{name:"예시 URL 입력"}).click();
    await intake.getByRole("button",{name:"상품 찾기"}).click();
    await intake.getByLabel("구매 사이즈").selectOption({label:"27"});
    assert.equal(await intake.getByRole("button",{name:"내 옷장에 저장"}).isDisabled(),true);
    await intake.getByRole("button",{name:"사진 · 사이즈표"}).click();
    await intake.getByText("인식된 표 수정 또는 텍스트 직접 가져오기").click();
    const field=intake.getByLabel("인식된 표");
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
