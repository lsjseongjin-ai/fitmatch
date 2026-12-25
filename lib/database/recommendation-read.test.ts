import assert from "node:assert/strict";
import { test } from "node:test";
import { sampleModels } from "../pants/catalog";
import { createSearchInput, searchProducts, type SearchInputs } from "../product-search";
import { productMeasurementKeys, type MeasurementKey } from "../product-storage";
import { buildPublishedPantsCandidates, searchPublishedPants, checkPublishedSize, type RecommendationRow } from "./recommendation-read";

const model = sampleModels.find((item) => item.name === "Basic Straight Denim")!;
const reference = sampleModels.find((item) => item.name === "데일리 팬츠")!.options[0];
const inputs: SearchInputs = Object.fromEntries(productMeasurementKeys.map((key) =>
  [key, createSearchInput(String(reference.measurements[key]), "cm")]));
const definition: Record<MeasurementKey, string> = {
  waist: "waist_flat_width", hip: "hip_flat_width", thigh: "thigh_flat_width",
  hem: "hem_flat_width", rise: "rise", length: "pants_length",
};
function rowsForModel(variantId = "blue-2026", productId = "denim"): RecommendationRow[] {
  return model.options.flatMap((option) => productMeasurementKeys.map((key): RecommendationRow => ({
    product_id: productId, variant_id: variantId, size_id: variantId + "-" + option.sizeLabel,
    model_name: model.name, brand_name: model.brand, size_label: option.sizeLabel, color: "blue", season: "2026",
    measurement_set_id: "set-" + variantId + "-" + option.sizeLabel, table_version: "v1", product_url: "https://example.invalid/denim",
    original_unit: "cm", protocol_version: "garment-v1", measurement_key: definition[key],
    method: key === "rise" || key === "length" ? "linear_length" : "flat_width",
    raw_unit: "cm", raw_value: String(option.measurements[key]), normalized_cm: String(option.measurements[key]),
    publication_state: "published", measurement_status: "verified", source_status: "verified",
    store_permission: "allowed", reuse_permission: "allowed", display_permission: "allowed", permission_confirmed: true,
  })));
}

test("database adapter reproduces existing 27 size / 96 point baseline and differences", () => {
  const expected = searchProducts(inputs, model.options);
  const actual = checkPublishedSize(rowsForModel(), "blue-2026", inputs);
  assert.equal(expected.status, "success");
  assert.equal(actual.status, "success");
  if (expected.status !== "success" || actual.status !== "success") assert.fail("comparison failed");
  assert.equal(actual.results[0].product.sizeLabel, "27");
  assert.equal(actual.results[0].score, 96);
  assert.deepEqual(actual.results.map(({ product, score, differences }) => [product.sizeLabel, score, differences]),
    expected.results.map(({ product, score, differences }) => [product.sizeLabel, score, differences]));
});

test("FIT SEARCH and SIZE CHECK share best size while distinct variants stay distinct", () => {
  const rows = [...rowsForModel(), ...rowsForModel("blue-2025")];
  const search = searchPublishedPants(rows, inputs);
  const check = checkPublishedSize(rows, "blue-2026", inputs);
  assert.equal(search.status, "success");
  assert.equal(check.status, "success");
  if (search.status !== "success" || check.status !== "success") assert.fail("comparison failed");
  assert.equal(search.results.length, 2);
  const selected = search.results.find((row) => row.product.variantId === "blue-2026");
  assert.deepEqual(selected, check.results[0]);
  const excluded = searchPublishedPants(rows, inputs, "blue-2026");
  assert.equal(excluded.status, "success");
  if (excluded.status === "success") assert.deepEqual(excluded.results.map((row) => row.product.variantId), ["blue-2025"]);
});

test("draft/archive, unverified data or independent permission failure exclude entire affected size", () => {
  for (const changed of [
    { publication_state: "draft" }, { publication_state: "archived" },
    { measurement_status: "unverified" }, { source_status: "rejected" },
    { store_permission: "unknown" }, { reuse_permission: "denied" },
    { display_permission: "unknown" }, { permission_confirmed: false },
  ]) {
    const rows = rowsForModel();
    assert.equal(buildPublishedPantsCandidates([{ ...rows[0], ...changed }, ...rows.slice(1)]).length, 3);
  }
});

test("missing, duplicate, conflicting revision or incompatible data cannot create a fit score", () => {
  const rows = rowsForModel();
  const size = rows.filter((row) => row.size_label === "27");
  assert.deepEqual(buildPublishedPantsCandidates(size.slice(1)), []);
  assert.deepEqual(buildPublishedPantsCandidates([...size, size[0]]), []);
  assert.deepEqual(buildPublishedPantsCandidates([{ ...size[0], table_version: "v2" }, ...size.slice(1)]), []);
  assert.deepEqual(buildPublishedPantsCandidates([{ ...size[0], measurement_set_id: "other" }, ...size.slice(1)]), []);
  assert.deepEqual(buildPublishedPantsCandidates([{ ...size[0], method: "circumference" }, ...size.slice(1)]), []);
  assert.deepEqual(buildPublishedPantsCandidates([{ ...size[0], raw_unit: "inch" }, ...size.slice(1)]), []);
  assert.deepEqual(buildPublishedPantsCandidates([{ ...size[0], normalized_cm: 0 }, ...size.slice(1)]), []);
  assert.deepEqual(buildPublishedPantsCandidates([{ ...size[0], raw_value: "0x23" }, ...size.slice(1)]), []);
  assert.deepEqual(buildPublishedPantsCandidates([{ ...size[0], normalized_cm: 45 }, ...size.slice(1)]), []);
});

test("inch-based rows retain original normalized comparison semantics", () => {
  const size = rowsForModel().filter((row) => row.size_label === "27");
  const inchRows = size.map((row) => ({
    ...row, raw_unit: "inch", original_unit: "inch", raw_value: "14", normalized_cm: "35.56",
  }));
  const candidates = buildPublishedPantsCandidates(inchRows);
  assert.equal(candidates.length, 1);
  assert.ok(Object.values(candidates[0].measurements).every((value) => value === 14 * 2.54));
});

test("unsafe product URL and nonexistent variant never become comparison result", () => {
  const rows = rowsForModel().map((row) => ({ ...row, product_url: "https://example.invalid/denim?token=private" }));
  assert.deepEqual(buildPublishedPantsCandidates(rows), []);
  assert.deepEqual(checkPublishedSize(rowsForModel(), "not-found", inputs), { status: "error", reason: "unknown_product" });
});

test("database candidates do not invent price, audience or local numeric IDs", () => {
  const candidate = buildPublishedPantsCandidates(rowsForModel())[0];
  for (const key of ["price", "id", "audience", "pantsType"]) assert.equal(key in candidate, false);
  assert.equal(candidate.tableVersion, "v1");
  assert.ok(candidate.measurementSetId);
});

test("canonical shop IDs survive the approved reader without bypassing permission or identity checks",()=>{
  const canonical="https://www.anais.co.kr/shop/shopdetail.html?branduid=98765432";
  const rows=rowsForModel().map(row=>({...row,product_url:canonical}));
  assert.ok(buildPublishedPantsCandidates(rows).length>0);
  assert.ok(buildPublishedPantsCandidates(rows).every(row=>row.productUrl===canonical));
  for(const url of [canonical+"&utm_source=private",canonical+"&branduid=2","https://www.anais.co.kr/shop/shopdetail.html","https://example.invalid/denim?idx=1"])
    assert.deepEqual(buildPublishedPantsCandidates(rows.map(row=>({...row,product_url:url}))),[]);
  assert.deepEqual(buildPublishedPantsCandidates(rows.map(row=>({...row,reuse_permission:"denied"}))),[]);
});
