import { test } from "node:test";
import assert from "node:assert/strict";
import { feedHeaders, parseSellerFeed } from "./feed";
const header = feedHeaders.join(",");
const row = "shop-a,one,Brand,Denim,women,denim,S,59000,35,46,29,29,21,99";
const csv = (...rows: string[]) => [header, ...rows].join("\n");
test("valid feed preserves seller scope and actual dimensions", () => {
  const result = parseSellerFeed(csv(row, row.replace(",S,", ",M,"), row.replace("shop-a", "shop-b")), "seller_provided");
  assert.equal(result.ok, true); if (!result.ok) return;
  assert.equal(result.models.length, 2); assert.equal(result.models[0].options.length, 2);
  assert.notEqual(result.models[0].modelKey, result.models[1].modelKey);
  assert.equal(result.models[0].options[0].measurements.waist, 35);
  assert.equal(result.models[0].options[0].sellerDataKind, "seller_provided");
});
test("any invalid row, incomplete measurements or duplicate size blocks the entire batch", () => {
  for (const invalid of [row, row.replace(",S,", ", s ,"), row.replace(",35,", ",0,"), row.replace(",99", ","), row.replace(",Denim,", ",Conflicting, ").replace(",S,", ",M,"), row.replace(",women,", ",unknown,")]) assert.equal(parseSellerFeed(csv(row, invalid), "demo").ok, false);
});
test("rejects malformed headers and disallows ambiguous seller IDs", () => {
  assert.equal(parseSellerFeed("bad\n" + row, "demo").ok, false);
  assert.equal(parseSellerFeed(csv(row.replace("shop-a", "shop:a")), "demo").ok, false);
});

test("optional product URL is normalized and conflicting URL rows are rejected", () => {
  const headerWithUrl = header + ",product_url";
  const url = "https://shop.example/item/one";
  const result = parseSellerFeed([headerWithUrl, row + "," + url + "#size"].join("\n"), "seller_provided");
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.models[0].productUrl, url);
  assert.equal(parseSellerFeed([headerWithUrl, row + ",file:///secret"].join("\n"), "seller_provided").ok, false);
  assert.equal(parseSellerFeed([headerWithUrl, row + "," + url, row.replace(",S,", ",M,") + ",https://shop.example/other"].join("\n"), "seller_provided").ok, false);
});
