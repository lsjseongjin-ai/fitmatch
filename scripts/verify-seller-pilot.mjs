// Browser regression with synthetic values only, including a fixture that
// exercises the authorized-mode code path. No real seller permission implied.
import assert from "node:assert/strict";
import { pilotExample } from "../lib/database/seller-pilot-example.ts";
import { previewSellerDraft } from "../lib/database/seller-draft.ts";
async function contents(download){
  const stream=await download.createReadStream();
  assert.ok(stream);
  const parts=[];for await(const part of stream)parts.push(part);
  return Buffer.concat(parts).toString("utf8");
}
export async function verifySellerPilot({browser,baseUrl}){
  const page=await browser.newPage({viewport:{width:390,height:844},acceptDownloads:true});
  const requests=[],errors=[];
  page.on("pageerror",err=>errors.push(String(err)));
  page.setDefaultTimeout(12000);
  try{
    await page.goto(baseUrl+"/seller/center",{waitUntil:"networkidle"});
    await page.getByRole("link",{name:"상품 데이터 파일럿 검사"}).click();
    await page.waitForURL("**/seller/pilot");
    await page.waitForLoadState("networkidle");
    page.on("request",r=>requests.push({method:r.method(),url:r.url(),body:r.postData()}));
    const results=page.getByRole("region",{name:"파일럿 결과"});
    const csv=page.getByRole("button",{name:"비공개 초안용 CSV 다운로드"});
    await page.getByRole("button",{name:"합성 예시 검사"}).click();
    await results.getByRole("heading",{name:"합성 예시 결과"}).waitFor();
    assert.match(await results.textContent(),/3\/5 \(60%\)/);
    assert.match(await results.textContent(),/1\/5 \(20%\)/);
    assert.match(await results.textContent(),/14\/15 \(93%\)/);
    assert.equal(await csv.count(),0);
    assert.equal(await results.getByText(/실측 대조 불일치/).count(),1);
    const reportPromise=page.waitForEvent("download");
    await page.getByRole("button",{name:"검사 요약 다운로드"}).click();
    const report=await contents(await reportPromise);
    assert.equal(JSON.parse(report).metrics.attempts,5);
    assert.ok(!report.includes("example.invalid")&&!report.includes("합성 브랜드"));
    const file=page.getByLabel("권한 확인한 파일럿 JSON (1MB 이하)");
    const upload=async data=>file.setInputFiles({name:"synthetic-fixture.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});
    const manifest={version:1,mode:"authorized",feedKey:"test-pilot",permission:{evidenceRef:"synthetic-test-only",store:true,reuse:true,display:true},
      products:[{...pilotExample.products[0],elapsedSeconds:37}]};
    await upload({...manifest,permission:{...manifest.permission,display:false}});
    await page.getByRole("alert").filter({hasText:"저장·재사용·표시 권한"}).waitFor();
    assert.equal(await results.count(),0);
    await upload(manifest);
    await results.getByRole("heading",{name:"제공 자료 검사 결과"}).waitFor();
    await csv.waitFor();
    const downloadPromise=page.waitForEvent("download");await csv.click();
    const output=await contents(await downloadPromise);
    const preview=previewSellerDraft(output,"test-pilot");
    assert.ok(preview.ok);assert.equal(preview.verification,"unverified");
    assert.equal(preview.sizeCount,1);assert.ok(!output.includes("synthetic-test-only"));
    // A later failure removes the previously valid draft download.
    await upload({...manifest,products:[{...manifest.products[0],table:null}]});
    await results.getByText(/전체 CSV 생성을 중단/).waitFor();
    assert.equal(await csv.count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
    assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
    assert.ok(requests.every(r=>r.method==="GET"&&new URL(r.url).origin===new URL(baseUrl).origin&&!r.body));
    assert.deepEqual(errors,[]);
    console.log("PASS local mobile pilot: synthetic denominators, report privacy, permission rejection, draft-only export, stale export removed, no data transmission");
  }finally{await page.close();}
}
