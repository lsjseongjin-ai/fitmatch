import assert from "node:assert/strict";
import { test } from "node:test";
import { findCatalogProducts, lookupProductUrl, searchCatalogProducts } from "./lookup";
import { getEmbedProduct } from "../embed/recommendation";

test("shared catalog search preserves existing name results and exact known URL", () => {
  const url = "https://my-fit.example.invalid/products/sample-pants-7";
  const result = findCatalogProducts(url);
  assert.equal(result.status, "found");
  assert.deepEqual(result.products, [lookupProductUrl(url)]);
  assert.deepEqual(findCatalogProducts("Basic Straight Denim").products, searchCatalogProducts("Basic Straight Denim"));
  assert.deepEqual(findCatalogProducts("데님").products, searchCatalogProducts("데님"));
});

test("explicit lookup mode refuses mismatched inputs and malformed URL", () => {
  for (const [query, mode] of [
    ["Basic Straight Denim", "url"], ["https://example.invalid/x", "name"], ["https://", "auto"],
    ["http://example.invalid/x", "auto"], ["https://u:p@example.invalid/x", "auto"],
  ] as const) assert.deepEqual(findCatalogProducts(query, mode), { status: "invalid_query", products: [] });
});

test("unknown URL and unsupported comparison category cannot become a selectable product", () => {
  assert.deepEqual(findCatalogProducts("https://unlisted.example.invalid/item"), { status: "not_found", products: [] });
  assert.deepEqual(findCatalogProducts("https://my-fit.example.invalid/products/daily-tee-black"), { status: "not_found", products: [] });
});

test("search result keys resolve to the same shared comparison model and size list", () => {
  const result = findCatalogProducts("Basic Straight Denim");
  assert.equal(result.status, "found");
  assert.equal(result.products.length, 1);
  const model = getEmbedProduct(result.products[0].modelKey);
  assert.ok(model);
  assert.deepEqual(model.options.map((item) => item.sizeLabel), result.products[0].sizes.map((item) => item.sizeLabel));
});
