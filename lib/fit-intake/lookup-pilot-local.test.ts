import assert from "node:assert/strict";
import { test } from "node:test";
import { discoverPilotProduct } from "./lookup-pilot-local";

test("existing catalog URL discovers demo pants with known sizes but no comparison authorization", async () => {
  const result = await discoverPilotProduct("https://my-fit.example.invalid/products/daily-pants-navy");
  assert.equal(result.status, "confirmation_required");
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].id, "demo-pants-navy");
  assert.equal(result.candidates[0].dataKind, "demo");
  assert.equal(result.candidates[0].comparisonEligible, false);
  assert.ok(result.candidates[0].sizeLabels.length > 0);
});

test("wardrobe discovery preserves multiple shirt variants and category", async () => {
  const result = await discoverPilotProduct("데일리 티셔츠");
  assert.equal(result.status, "confirmation_required");
  assert.equal(result.candidates.length, 2);
  assert.ok(result.candidates.every((candidate) => candidate.category === "short_sleeve_tshirt" && candidate.dataKind === "demo"));
});

test("unknown external product stays unavailable when no provider is configured", async () => {
  assert.equal((await discoverPilotProduct("https://unknown.example.invalid/product/1")).status, "not_found");
});
