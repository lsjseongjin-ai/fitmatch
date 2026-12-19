import assert from "node:assert/strict";
import { test } from "node:test";
import { createMyFitDraft } from "../my-fit/catalog";
import { confirmedReferences, wardrobeReferences } from "./references";
import { recommendEmbedSize } from "./recommendation";
import { lookupProductUrl, searchCatalogProducts } from "../fit-intake/lookup";

test("known product name and URL lead to the same product-specific size engine", () => {
  const item = lookupProductUrl("https://my-fit.example.invalid/products/sample-pants-7");
  assert.equal(item?.modelKey, "sample-pants-7");
  assert.ok(searchCatalogProducts("Basic Straight Denim").some((entry) => entry.modelKey === item?.modelKey));
  assert.equal(lookupProductUrl("https://unknown.example/item"), null);
});
test("wardrobe only uses confirmed catalog choices, never guessed garment measurements", () => {
  const draft = createMyFitDraft({ query: "Basic Straight Denim", variantId: "sample-pants-7", sizeId: "sample-pants-7-27" });
  assert.equal(draft.ok, true);
  if (!draft.ok) return;
  const records = wardrobeReferences([{ id: "1", ...draft.draft }, { id: "2", query: "Unknown", purchasedSizeLabel: "M" }]);
  assert.equal(records.length, 1);
  const result = recommendEmbedSize("sample-pants-7", records[0].inputs);
  assert.equal(result.status, "success");
  if (result.status !== "success") return;
  assert.equal(result.results[0].product.sizeLabel, "27");
  assert.equal(result.results[0].score, 100);
});

test("confirmed imported garments support partial measurements without treating absent values as zero", () => {
  const records = confirmedReferences(JSON.stringify([{ id: "a", name: "내 청바지", sizeLabel: "27", source: "image", measurementsCm: { waist: 35, thigh: 29, length: 99 } }]));
  assert.equal(records?.[0].kind, "confirmed");
  assert.equal(records?.[0].inputs.hip, undefined);
  assert.equal(records?.[0].inputs.waist?.valueCm, 35);
  assert.equal(confirmedReferences("invalid"), null);
});
