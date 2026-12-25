import assert from "node:assert/strict";
import { test } from "node:test";
import { lookupProductUrl, matchesProductUrl, publicProductUrl } from "./public-product-url";

const desktop="https://www.anais.co.kr/shop/shopdetail.html?branduid=98765432";
const mobile="https://anais.co.kr/m/product.html?branduid=98765432";
const morvern="https://www.morvern.co.kr/shop_view/?idx=98765432";
test("only explicit canonical shop queries can be public; lookup strips supported navigation",()=>{
  assert.equal(publicProductUrl(desktop),desktop);
  assert.equal(publicProductUrl(morvern),morvern);
  assert.equal(publicProductUrl("https://example.invalid/denim"),"https://example.invalid/denim");
  assert.equal(lookupProductUrl(mobile+"&utm_source=private#size"),mobile);
  assert.ok(matchesProductUrl(desktop,mobile+"&utm_source=private#size"));
  assert.ok(!matchesProductUrl(desktop,morvern));
  assert.ok(!matchesProductUrl(desktop,mobile+"1"));
});
test("unrecognized, noncanonical or ambiguous URLs fail closed",()=>{
  for(const raw of [
    desktop+"&branduid=1",desktop+"&color=blue",desktop+"&utm_source=private",desktop+"#size",
    "https://www.anais.co.kr/shop/shopdetail.html","https://www.morvern.co.kr/shop_view/",
    "https://www.morvern.co.kr/shop_view/?idx=012","https://www.morvern.co.kr/shop_view/?idx=1%32",
    "https://www.morvern.co.kr.evil.invalid/shop_view/?idx=1","https://example.invalid/denim?token=private",
    "https://example.invalid/denim?","https://127.0.0.1/denim","https://example.local/denim","https://user:password@example.invalid/denim",
    "https://example.invalid/\\denim",
  ])assert.equal(publicProductUrl(raw),null,raw);
  assert.equal(lookupProductUrl(desktop+"&color=blue"),null);
  assert.equal(lookupProductUrl(desktop+"&branduid=1"),null);
});
