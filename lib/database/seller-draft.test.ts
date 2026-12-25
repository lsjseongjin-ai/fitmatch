import assert from "node:assert/strict";
import { test } from "node:test";
import { feedHeaders } from "../seller-catalog/feed";
import { previewSellerDraft, prepareSellerDraftSubmission } from "./seller-draft";

const row = "shop-a,denim-1,Brand,Denim,women,denim,S,59000,35,46,29,29,21,99";
const medium = row.replace(",S,", ",M,").replace("59000", "61000").replace(",35,", ",37,");
const other = row.replace("denim-1", "denim-2").replace("Denim", "Other denim");
const csv = (...rows: string[]) => [feedHeaders.join(","), ...rows].join("\n");
const org = "20000000-0000-0000-0000-000000000001";

test("seller feed groups multiple product IDs and size-level price/measurements without marking verified", () => {
  const result = previewSellerDraft(csv(row, medium, other), "shop-a");
  if (!result.ok) assert.fail(result.errors.join(";"));
  assert.equal(result.verification, "unverified");
  assert.equal(result.products.length, 2);
  assert.equal(result.sizeCount, 3);
  assert.deepEqual(result.products[0].sizes.map(({ size_label, price_krw }) => [size_label, price_krw]), [["M", 61000], ["S", 59000]]);
  assert.equal(result.products[0].sizes[0].measurements.waist, 37);
  assert.ok(!JSON.stringify(result.products).includes("modelKey"));
});

test("foreign seller ID or multi-seller batch cannot be submitted to the selected organization", () => {
  assert.equal(previewSellerDraft(csv(row), "shop-b").ok, false);
  assert.equal(previewSellerDraft(csv(row, other.replace("shop-a", "shop-b")), "shop-a").ok, false);
  assert.equal(previewSellerDraft(csv(row), "").ok, false);
});

test("existing strict CSV validation blocks entire batch for bad rows and NFKC duplicate sizes", () => {
  for (const invalid of [medium.replace(",37,", ",0,"), medium.replace(",M,", ",Ｓ,"), medium.replace("Denim", "Wrong model"), medium.replace(",99", ",")])
    assert.equal(previewSellerDraft(csv(row, invalid), "shop-a").ok, false);
});

test("preview is deterministic under product and size row reorder", () => {
  assert.deepEqual(previewSellerDraft(csv(row, other, medium), "shop-a"), previewSellerDraft(csv(medium, other, row), "shop-a"));
});

test("product URLs are optional but query tokens and unsafe URLs are rejected", () => {
  const header = feedHeaders.join(",") + ",product_url";
  for (const url of ["https://shop.example/item?private=abc", "https://user:secret@shop.example/item", "http://shop.example/item"])
    assert.equal(previewSellerDraft(header + "\n" + row + "," + url, "shop-a").ok, false);
  const result = previewSellerDraft(header + "\n" + row + ",https://shop.example/item", "shop-a");
  if (!result.ok) assert.fail(result.errors.join(";"));
  assert.equal(result.products[0].product_url, "https://shop.example/item");
});

test("submission is explicit and never embeds user, publication or extra fields", () => {
  const result = previewSellerDraft(csv(row), "shop-a");
  if (!result.ok) assert.fail(result.errors.join(";"));
  assert.deepEqual(prepareSellerDraftSubmission(result, org, false), { ok: false, reason: "confirmation_required" });
  assert.deepEqual(prepareSellerDraftSubmission(result, "other", true), { ok: false, reason: "invalid_preview" });
  const product = { ...result.products[0], verified: true, owner_id: "forged" };
  const payload = prepareSellerDraftSubmission({ ...result, products: [product] }, org, true);
  assert.equal(payload.ok, true);
  if (!payload.ok) assert.fail("submission rejected");
  assert.equal(payload.args.p_organization_id, org);
  assert.equal(payload.args.p_feed_key, "shop-a");
  assert.ok(!JSON.stringify(payload).includes("verified"));
  assert.ok(!JSON.stringify(payload).includes("owner_id"));
  assert.ok(!JSON.stringify(payload).includes("published"));
});

test("preview rejects out-of-scope feed size and product metadata", () => {
  const products = Array.from({ length: 201 }, (_, i) => row.replace("denim-1", "denim-" + i));
  assert.equal(previewSellerDraft(csv(...products), "shop-a").ok, false);
  const sizes = Array.from({ length: 101 }, (_, i) => row.replace(",S,", ",Size" + i + ","));
  assert.equal(previewSellerDraft(csv(...sizes), "shop-a").ok, false);
});

test("seller preview preserves canonical shop IDs and rejects tracking, missing or ambiguous IDs",()=>{
  const header=feedHeaders.join(",")+",product_url";
  const desktop="https://www.anais.co.kr/shop/shopdetail.html?branduid=98765432";
  const morvern="https://www.morvern.co.kr/shop_view/?idx=98765432";
  for(const url of [desktop,morvern]){
    const result=previewSellerDraft(header+"\n"+row+","+url,"shop-a");
    assert.ok(result.ok);
    assert.equal(result.products[0].product_url,url);
  }
  for(const url of [desktop+"&utm_source=secret",desktop+"&branduid=2",desktop+"#fragment",morvern.split("?")[0],morvern+"&option=S"])
    assert.equal(previewSellerDraft(header+"\n"+row+","+url,"shop-a").ok,false,url);
});
