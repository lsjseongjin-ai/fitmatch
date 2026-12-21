// Optional browser check against the same disposable SQL-backed production app.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { verifyConsumerJourney } from "./verify-consumer-journey.mjs";

export async function verifyServerUi({baseUrl,variantId,browserDirectory,phase="approved"}) {
  const require=createRequire(resolve(browserDirectory,"package.json"));
  const {default:binary}=await import(pathToFileURL(require.resolve("@sparticuz/chromium")).href);
  const playwright=await import(pathToFileURL(require.resolve("playwright-core")).href);
  const chromium=playwright.chromium??playwright.default.chromium;
  const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args.filter(arg=>arg!=="--disable-web-security"),headless:true});
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(15000);
    const errors=[];
    page.on("pageerror",error=>errors.push(String(error)));
    const open=path=>page.goto(baseUrl+path,{waitUntil:"networkidle"});
    const verify=async(scope,button)=>{
      await scope.getByRole("button",{name:"예시 기준 옷 불러오기"}).click();
      await scope.getByRole("button",{name:button,exact:true}).click();
      await scope.locator(".sc-score").waitFor({state:"visible"});
      assert.equal(await scope.locator(".sc-size").textContent(),"27");
      assert.equal(await scope.locator(".sc-score").textContent(),"96점");
      assert.equal(await scope.locator(".sc-table-row").count(),6);
      return scope.locator(".sc-table-row").allTextContents();
    };
    if(phase==="approved"){
      await open("/fit-search/server");
      const searched=await verify(page,"맞춤 상품 찾기");
      await page.getByRole("link",{name:"이 상품 사이즈별 비교"}).click();
      await page.waitForURL("**/size-check/server?variant=*");
      await page.waitForLoadState("networkidle");
      const checked=await verify(page.getByRole("region",{name:"서버 사이즈 비교"}),"사이즈 비교");
      assert.deepEqual(checked,searched);
      const ranking=await page.locator(".sc-rank:visible").allTextContents();
      assert.ok(ranking.length>1);
      await page.getByRole("button",{name:"쇼핑몰 위젯 미리보기"}).click();
      const frame=page.frameLocator("iframe");
      assert.deepEqual(await verify(frame,"사이즈 비교"),searched);
      assert.deepEqual(await frame.locator(".sc-rank").allTextContents(),ranking);
      await open("/size-check/server");
      await page.getByLabel("브랜드·상품명 또는 등록된 상품 URL").fill("https://example.invalid/denim");
      await page.getByRole("button",{name:"검색",exact:true}).click();
      assert.deepEqual(await verify(page,"사이즈 비교"),searched);
      await page.getByRole("button",{name:"직접 입력 / 초기화"}).click();
      await page.getByRole("button",{name:"사이즈 비교",exact:true}).click();
      await page.getByRole("alert").filter({hasText:"실측을 최소 3개"}).waitFor();
      await page.getByLabel("허리 단면 (cm)").fill("35");
      await page.getByLabel("엉덩이 단면 (cm)").fill("46");
      await page.getByLabel("허벅지 단면 (cm)").fill("29");
      await page.getByRole("button",{name:"사이즈 비교",exact:true}).click();
      await page.locator(".sc-score").waitFor();
      assert.equal(await page.locator(".sc-table-row").count(),3);
      await open("/embed?data=server&variant=bad");
      await page.getByRole("alert").filter({hasText:"상품 식별자"}).waitFor();
      await open("/embed?product=sample-pants-7&example=1");
      // Legacy local widget remains independent of server mode.
      await page.locator(".sc-score").waitFor();
      assert.equal(await page.locator(".sc-size").textContent(),"27");
      await verifyConsumerJourney({browser,baseUrl});
      console.log("PASS mobile Chromium server search, selected size check, sandboxed iframe, URL match and manual recovery");
    } else if(phase==="revoked"){
      await open("/embed?data=server&variant="+variantId);
      await page.getByRole("alert").filter({hasText:"현재 비교 가능한 게시 상품이 없습니다"}).waitFor();
      assert.equal(await page.locator(".sc-size").count(),0);
      console.log("PASS mobile Chromium revoked server widget shows no fallback");
    }else{
      await open("/size-check/server");
      await page.getByRole("alert").filter({hasText:"서버 카탈로그에 연결할 수 없습니다"}).waitFor();
      console.log("PASS mobile Chromium unconfigured catalog shows outage");
    }
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
}
