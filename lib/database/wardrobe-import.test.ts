import assert from "node:assert/strict";
import { test } from "node:test";
import { myFitStorageKey } from "../my-fit/storage";
import { fitReferencesKey } from "../fit-intake/references";
import { previewWardrobeImport, selectWardrobeImport, wardrobeImportKey } from "./wardrobe-import";

const local = { version: 1, entries: [
  { id: "old-1", query: "데일리 팬츠", purchasedSizeLabel: " 28 ", selection: {
    brand: "루프웨어", modelName: "데일리 팬츠", variantLabel: "네이비 · 2026", variantId: "demo-pants-navy", sizeId: "demo-pants-navy-28",
  } },
  { id: "old-2", query: "https://shop.example.invalid/items/42", purchasedSizeLabel: "M" },
] };
const refs = [{ id: "old-1", name: "내 청바지", sizeLabel: "27", source: "url", sourceUrl: "https://example.invalid/p?token=secret",
  measurementsCm: { waist: 35, hip: 48, thigh: 30 } }];
function storage(localRaw: string | null = JSON.stringify(local), refsRaw: string | null = JSON.stringify(refs)) {
  return { getItem(key: string) { return key === myFitStorageKey ? localRaw : key === fitReferencesKey ? refsRaw : null; } };
}

test("preview merges both old storage shapes without promoting local IDs or measurements", () => {
  const preview = previewWardrobeImport(storage());
  assert.equal(preview.status, "ready");
  if (preview.status !== "ready") assert.fail("preview blocked");
  assert.deepEqual(preview.rows, [
    { legacy_key: "my-fit-v1", legacy_id: "old-1", input_kind: "name", input_text: "루프웨어 데일리 팬츠 네이비 · 2026", purchased_size_label: "28" },
    { legacy_key: "my-fit-v1", legacy_id: "old-2", input_kind: "url", input_text: "https://shop.example.invalid/items/42", purchased_size_label: "M" },
    { legacy_key: "confirmed-references-v1", legacy_id: "old-1", input_kind: "name", input_text: "내 청바지", purchased_size_label: "27" },
  ]);
  assert.deepEqual(preview.skipped, []);
  assert.equal(new Set(preview.rows.map(wardrobeImportKey)).size, 3);
  assert.ok(!JSON.stringify(preview).includes("secret"));
});

test("corrupted data in either store blocks entire import, null means empty", () => {
  assert.deepEqual(previewWardrobeImport(storage("{")), { status: "blocked", reason: "invalid_data" });
  assert.deepEqual(previewWardrobeImport(storage(JSON.stringify(local), "{")), { status: "blocked", reason: "invalid_data" });
  assert.deepEqual(previewWardrobeImport(storage(null, null)), { status: "ready", rows: [], skipped: [] });
  assert.deepEqual(previewWardrobeImport({ getItem() { throw new Error("offline"); } }), { status: "blocked", reason: "read_failed" });
});

test("duplicates within legacy keys are rejected and identical IDs across keys are independent", () => {
  assert.deepEqual(previewWardrobeImport(storage(JSON.stringify({ version: 1, entries: [local.entries[0], local.entries[0]] }))),
    { status: "blocked", reason: "invalid_data" });
  assert.deepEqual(previewWardrobeImport(storage(JSON.stringify(local), JSON.stringify([refs[0], refs[0]]))),
    { status: "blocked", reason: "invalid_data" });
});

test("private URL parameters, fragments and unsupported URL schemes remain local", () => {
  const queries = ["https://shop.example.invalid/item?token=secret", "https://shop.example.invalid/item#variant",
    "http://shop.example.invalid/item", "https://user:password@shop.example.invalid/item", "file:///tmp/x",
    "https://127.0.0.1/item", "www.shop.example.invalid/item", "https://shop.example.invalid:8443/item"];
  const input = { version: 1, entries: queries.map((query, index) => ({ id: "old-" + index, query, purchasedSizeLabel: "M" })) };
  const preview = previewWardrobeImport(storage(JSON.stringify(input), null));
  assert.equal(preview.status, "ready");
  if (preview.status !== "ready") assert.fail("preview blocked");
  assert.deepEqual(preview.rows, []);
  assert.equal(preview.skipped.length, queries.length);
  assert.ok(!JSON.stringify(preview).includes("secret"));
});

test("explicit user confirmation and exact selected row keys required", () => {
  const preview = previewWardrobeImport(storage());
  assert.equal(preview.status, "ready");
  if (preview.status !== "ready") assert.fail("preview blocked");
  const key = wardrobeImportKey(preview.rows[2]);
  assert.deepEqual(selectWardrobeImport(preview, [key], false), { ok: false, reason: "confirmation_required" });
  assert.deepEqual(selectWardrobeImport(preview, [], true), { ok: false, reason: "invalid_selection" });
  assert.deepEqual(selectWardrobeImport(preview, [key, key], true), { ok: false, reason: "invalid_selection" });
  assert.deepEqual(selectWardrobeImport(preview, ["other"], true), { ok: false, reason: "invalid_selection" });
  assert.deepEqual(selectWardrobeImport(preview, [key], true), { ok: true, args: { p_items: [preview.rows[2]], p_confirmed: true } });
});

test("RPC payload selects metadata only even if preview carries extra fields", () => {
  const preview = previewWardrobeImport(storage());
  if (preview.status !== "ready") assert.fail("preview blocked");
  const row = { ...preview.rows[0], owner_id: "other", measurementsCm: { waist: 35 }, verified: true };
  const result = selectWardrobeImport({ ...preview, rows: [row] }, [wardrobeImportKey(row)], true);
  assert.deepEqual(result, { ok: true, args: { p_items: [preview.rows[0]], p_confirmed: true } });
});

test("oversized data is blocked and invalid metadata is skipped without writing original", () => {
  assert.deepEqual(previewWardrobeImport(storage(" ".repeat(250001), null)), { status: "blocked", reason: "limit_exceeded" });
  const entries = Array.from({ length: 201 }, (_, i) => ({ id: "id-" + i, query: "pants", purchasedSizeLabel: "M" }));
  assert.deepEqual(previewWardrobeImport(storage(JSON.stringify({ version: 1, entries }), null)), { status: "blocked", reason: "limit_exceeded" });
  const raw = JSON.stringify({ version: 1, entries: [{ id: "bad id", query: "pants", purchasedSizeLabel: "M" }] });
  const source = storage(raw, null);
  assert.deepEqual(previewWardrobeImport(source), { status: "ready", rows: [], skipped: [{ legacyKey: "my-fit-v1", index: 0, reason: "invalid_metadata" }] });
  assert.equal(source.getItem(myFitStorageKey), raw);
});
