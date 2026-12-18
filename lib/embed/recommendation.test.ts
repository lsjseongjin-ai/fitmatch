import { test } from "node:test";
import assert from "node:assert/strict";
import { getEmbedProduct, recommendEmbedSize } from "./recommendation";
import { createSearchInput, searchProducts } from "../product-search";
import { sampleOptions } from "../pants/catalog";

const inputs = { waist: createSearchInput("35", "cm"), hip: createSearchInput("46", "cm"), thigh: createSearchInput("29", "cm"), rise: createSearchInput("29", "cm"), hem: createSearchInput("21", "cm"), length: createSearchInput("99", "cm") };
test("embed only recommends sizes of the specified product", () => {
  const result = recommendEmbedSize("sample-pants-7", inputs);
  assert.equal(result.status, "success");
  if (result.status !== "success") return;
  assert.equal(result.results.length, 4);
  assert.equal(result.results[0].product.sizeLabel, "27");
  assert.equal(result.results[0].score, 100);
  assert.ok(result.results.every((row) => row.product.modelKey === "sample-pants-7"));
});
test("embed uses the existing standalone scoring algorithm", () => {
  const result = recommendEmbedSize("sample-pants-5", inputs);
  const standalone = searchProducts(inputs, sampleOptions);
  assert.equal(result.status, "success");
  assert.equal(standalone.status, "success");
  if (result.status !== "success" || standalone.status !== "success") return;
  assert.deepEqual(result.results, standalone.results.filter((row) => row.product.modelKey === "sample-pants-5"));
});
test("no fallback or cross-product results for missing or invalid product", () => {
  for (const key of [null, "", "missing"]) {
    assert.equal(getEmbedProduct(key), undefined);
    assert.deepEqual(recommendEmbedSize(key, inputs), { status: "error", reason: "unknown_product" });
  }
});
test("rejects missing and invalid measurements using the shared engine", () => {
  assert.deepEqual(recommendEmbedSize("sample-pants-7", {}), { status: "error", reason: "insufficient_measurements" });
  assert.deepEqual(recommendEmbedSize("sample-pants-7", { ...inputs, waist: createSearchInput("-1", "cm") }), { status: "error", reason: "invalid_measurement" });
});

test("shared merchant listing yields the same size and score in the embedded and standalone engines", async () => {
  const { sellerOptions } = await import("../pants/catalog");
  const key = "seller-demo-store-001";
  const result = recommendEmbedSize(key, inputs);
  const standalone = searchProducts(inputs, [...sampleOptions, ...sellerOptions]);
  assert.equal(result.status, "success");
  assert.equal(standalone.status, "success");
  if (result.status !== "success" || standalone.status !== "success") return;
  assert.equal(result.results.length, 3);
  assert.equal(result.results[0].product.sizeLabel, "S");
  assert.equal(result.results[0].score, 100);
  assert.deepEqual(result.results, standalone.results.filter((row) => row.product.modelKey === key));
});
