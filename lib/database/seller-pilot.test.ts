import assert from "node:assert/strict";
import {test} from "node:test";
import {evaluateSellerPilot,pilotMaxBytes} from "./seller-pilot";
import {pilotExample} from "./seller-pilot-example";
import {previewSellerDraft} from "./seller-draft";

const run=(v:unknown)=>evaluateSellerPilot(JSON.stringify(v));
const first=pilotExample.products[0];
const permission={evidenceRef:"fixture-only",store:true,reuse:true,display:true};
const authorized=(products:unknown[])=>({version:1,mode:"authorized",feedKey:"test-pilot",permission,products});
test("synthetic cohort reports failed and unknown attempts in the product denominator, no draft CSV",()=>{
  const r=run(pilotExample);assert.ok(r.ok);
  assert.deepEqual(r.metrics,{attempts:5,parsedProducts:3,completeProducts:2,readyProducts:1,knownInventoryProducts:4,
    expectedSizes:4,recognizedCells:15,referenceCells:24,comparedCells:15,matchingCells:14,timedProducts:0,totalSeconds:0,meanSeconds:null});
  assert.equal(r.exportBlocked,"synthetic");assert.equal(r.csv,null);
  assert.ok(r.rows[1].reasons.includes("missing_measurements"));
  assert.ok(r.rows[2].reasons.includes("reference_mismatch"));
  assert.ok(r.rows[3].reasons.includes("missing_inventory"));
  assert.ok(r.rows[4].reasons.includes("flat_unconfirmed"));
  assert.ok(!JSON.stringify(r).includes(first.url));
});
test("actual-mode fixture export requires complete independently matched cohort and remains unverified draft",()=>{
  const r=run(authorized([{...first,url:"https://www.anais.co.kr/shop/shopdetail.html?branduid=98765432&utm_source=private-marker",elapsedSeconds:40}]));
  assert.ok(r.ok&&r.csv);assert.equal(r.exportBlocked,null);
  assert.equal(r.metrics.meanSeconds,40);assert.equal(r.metrics.timedProducts,1);
  assert.ok(!r.csv.includes("private-marker"));assert.ok(!r.csv.includes(permission.evidenceRef));
  const p=previewSellerDraft(r.csv,"test-pilot");assert.ok(p.ok);
  assert.equal(p.verification,"unverified");
  assert.equal(p.products[0].product_url,"https://www.anais.co.kr/shop/shopdetail.html?branduid=98765432");
  assert.equal(p.products[0].sizes[0].measurements.waist,35);
});
test("missing permissions and malformed or oversized manifests fail closed before export",()=>{
  for(const p of [null,{...permission,store:false},{...permission,reuse:false},{...permission,display:false},{...permission,evidenceRef:""}])
    assert.equal(run({...authorized([first]),permission:p}).ok,false);
  assert.equal(run({...pilotExample,permission}).ok,false);
  assert.equal(run(authorized([{...first,extra:"x"}])).ok,false);
  assert.equal(run(authorized([{...first,sizes:[first.sizes[0],{...first.sizes[0],label:"Ｍ"}]}])).ok,false);
  assert.equal(evaluateSellerPilot("x".repeat(pilotMaxBytes+1)).ok,false);
});
test("same product ID or aliased public URL across rows fails both products without silently omitting rows",()=>{
  for(const products of [
    [first,{...first,url:"https://example.invalid/other"}],
    [{...first,url:"https://www.anais.co.kr/shop/shopdetail.html?branduid=98765432"},{...first,productId:"example-x",url:"https://anais.co.kr/m/product.html?branduid=98765432"}],
  ]){
    const r=run(authorized(products));assert.ok(r.ok);
    assert.equal(r.metrics.readyProducts,0);assert.equal(r.csv,null);
    assert.ok(r.rows.every(row=>row.reasons.includes("duplicate_identity")));
  }
});
test("extra option, wrong URL, missing price or independent reference block the whole draft export",()=>{
  for(const [patch,reason] of [
    [{table:first.table+"\nL 허리단면 35 밑위 29 총장 99"},"size_mismatch"],
    [{url:"https://example.invalid/denim?secret=1"},"identity"],
    [{sizes:[{...first.sizes[0],priceKrw:null}]},"missing_price"],
    [{sizes:[{...first.sizes[0],referenceCm:null}]},"reference_missing"],
  ] as const){
    const r=run(authorized([first,{...first,productId:"example-x",url:"https://example.invalid/other",...patch}]));
    assert.ok(r.ok);
    assert.equal(r.metrics.readyProducts,1);assert.equal(r.csv,null);assert.equal(r.exportBlocked,"incomplete");
    assert.ok(r.rows[1].reasons.includes(reason),JSON.stringify(r.rows[1]));
  }
});
test("time statistics use only measured attempts, including unsuccessful ones",()=>{
  const r=run(authorized([{...first,elapsedSeconds:20},{...first,productId:"new",url:"https://example.invalid/other",table:null,elapsedSeconds:50}]));
  assert.ok(r.ok);assert.equal(r.metrics.meanSeconds,35);assert.equal(r.metrics.timedProducts,2);assert.equal(r.csv,null);
});

test("unavailable URL is counted; formula-like CSV metadata is blocked without changing original labels",()=>{
  const missing=run(authorized([{...first,url:null}]));
  assert.ok(missing.ok);assert.equal(missing.metrics.attempts,1);assert.equal(missing.csv,null);
  assert.ok(missing.rows[0].reasons.includes("identity"));
  const formula=run(authorized([{...first,name:"=1+1"}]));
  assert.ok(formula.ok);assert.equal(formula.csv,null);assert.ok(formula.rows[0].reasons.includes("draft_invalid"));
});
