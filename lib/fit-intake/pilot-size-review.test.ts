import assert from "node:assert/strict";
import { test } from "node:test";
import { measurementProtocolVersion, type ProductSource } from "../catalog/model";
import { lookupWithPilot, type PilotCandidate, type PilotResult } from "./lookup-pilot";
import { preparePilotTableReview, selectPilotSize } from "./pilot-size-review";

const url = "https://seller.example.invalid/denim/blue";
const candidate: PilotCandidate = {
  id: "blue-2026", sourceId: "source-a", origin: "external", dataKind: "external_unverified",
  brand: "Synthetic Brand", name: "Denim", variantLabel: "Blue 2026",
  category: "pants", url, sizeLabels: ["026", "027"], comparisonEligible: false,
};
const result: PilotResult = { status: "confirmation_required", candidates: [candidate] };
const selection = { candidateId: candidate.id, sourceId: candidate.sourceId, purchasedSize: "０２７" };
const source: ProductSource = {
  id: "source-a", provider: "synthetic fixture", kind: "external_lookup", method: "api",
  externalId: "fixture", verificationStatus: "unverified", permissionEvidence: "fixture only",
  checkedAt: "2026-12-20T00:00:00Z", permissions: {
    lookup: "allowed", display: "allowed", store: "unknown", reuse: "denied",
  },
};
const envelope = {
  sourceId: source.id, candidateId: candidate.id, productUrl: url, category: "pants",
  unit: "inch", tableVersion: "fixture-1", retrievedAt: "2026-12-20T01:00:00Z",
  measurementKind: "garment", protocolVersion: measurementProtocolVersion,
  table: "SIZE\t허리단면\t엉덩이단면\t허벅지단면\n026\t13.5\t18\t11\n027\t14\t19\t12",
};

test("selection uses source and candidate ID and preserves exact size label despite NFKC input", () => {
  const selected = selectPilotSize(result, selection);
  assert.ok(selected.ok);
  assert.equal(selected.sizeLabel, "027");
  assert.equal(selected.comparisonEligible, false);
  assert.deepEqual(selectPilotSize(result, { ...selection, purchasedSize: "27" }),
    { ok: false, reason: "size_unavailable" });
});

test("same product ID across providers requires source-specific selection and duplicate matches are rejected", () => {
  const other = { ...candidate, sourceId: "source-b" };
  const ambiguous: PilotResult = { status: "confirmation_required", candidates: [candidate, other] };
  const selected = selectPilotSize(ambiguous, { ...selection, sourceId: "source-b" });
  assert.ok(selected.ok);
  assert.equal(selected.candidate.sourceId, "source-b");
  assert.deepEqual(selectPilotSize(ambiguous, { ...selection, sourceId: undefined }),
    { ok: false, reason: "candidate_unconfirmed" });
  assert.deepEqual(selectPilotSize({ status: "confirmation_required", candidates: [candidate, candidate] }, selection),
    { ok: false, reason: "candidate_unconfirmed" });
});

test("review normalizes selected row only and never authorizes comparison or persistence", () => {
  const response = preparePilotTableReview(result, selection, source, envelope);
  assert.ok(response.ok);
  assert.deepEqual(response.review.selectedSize, { sizeLabel: "027", measurementsCm: { waist: 35.56, hip: 48.26, thigh: 30.48 } });
  assert.equal(response.review.originalUnit, "inch");
  assert.equal(response.review.tableVersion, "fixture-1");
  assert.equal(response.review.comparisonEligible, false);
  assert.equal(response.review.verificationStatus, "unverified");
});

test("CSV tables use existing parser and only matching advertised sizes", () => {
  const response = preparePilotTableReview(result, selection, source, {
    ...envelope, unit: "cm", table: "SIZE,허리단면,엉덩이단면,허벅지단면\n027,35,48,30",
  });
  assert.ok(response.ok);
  assert.equal(response.review.selectedSize.measurementsCm.waist, 35);
});

test("wrong source, product URL, or season-specific ID refuses table linking", () => {
  for (const raw of [{ ...envelope, candidateId: "blue-2025" }, { ...envelope, sourceId: "source-b" },
    { ...envelope, productUrl: url + "-other" }, null]) {
    assert.deepEqual(preparePilotTableReview(result, selection, source, raw), { ok: false, reason: "source_mismatch" });
  }
});

test("permission is rechecked at review time and response claims cannot override it", () => {
  const revoked = { ...source, permissions: { ...source.permissions, display: "denied" as const } };
  assert.deepEqual(preparePilotTableReview(result, selection, revoked, { ...envelope, display: "allowed" }),
    { ok: false, reason: "permission_required" });
});

test("unit, protocol, date, version and body-versus-garment conflicts block review", () => {
  for (const raw of [{ ...envelope, unit: undefined }, { ...envelope, measurementKind: "body" },
    { ...envelope, protocolVersion: "unknown" }, { ...envelope, tableVersion: "" },
    { ...envelope, retrievedAt: "2026-02-30T00:00:00Z" }]) {
    assert.deepEqual(preparePilotTableReview(result, selection, source, raw), { ok: false, reason: "invalid_table_metadata" });
  }
});

test("ambiguous or circumference headers, duplicate size, missing values and invalid numbers are rejected", () => {
  for (const table of [
    envelope.table.replace("허리단면", "허리"), envelope.table.replace("허리단면", "허리둘레"),
    envelope.table.replace("026", "027"), envelope.table.replace("\t14\t", "\t-\t"),
    envelope.table.replace("\t14\t", "\t-14\t"),
  ]) {
    assert.deepEqual(preparePilotTableReview(result, selection, source, { ...envelope, table }),
      { ok: false, reason: "invalid_table" });
  }
});

test("unknown or unavailable table size is not substituted", () => {
  assert.deepEqual(preparePilotTableReview(result, selection, source, { ...envelope, table: envelope.table.replace("026", "029") }),
    { ok: false, reason: "table_size_conflict" });
  assert.deepEqual(preparePilotTableReview(result, selection, source, { ...envelope, table: envelope.table.split("\n").slice(0, 2).join("\n") }),
    { ok: false, reason: "size_missing_from_table" });
});

test("unsupported category remains discoverable but cannot use pants table review", () => {
  const shirt = { ...candidate, category: "short_sleeve_tshirt" as const };
  assert.deepEqual(preparePilotTableReview({ status: "confirmation_required", candidates: [shirt] }, selection, source, envelope),
    { ok: false, reason: "unsupported_category" });
});

test("synthetic discovery to explicit selection and table review stays outside comparison", async () => {
  const discovered = await lookupWithPilot(url, () => [], [{
    source, origins: ["https://seller.example.invalid"], supportsNameSearch: false,
    search: async () => [candidate],
  }]);
  assert.equal(discovered.status, "confirmation_required");
  const reviewed = preparePilotTableReview(discovered, selection, source, envelope);
  assert.ok(reviewed.ok);
  assert.equal(reviewed.review.selectedSize.sizeLabel, "027");
  assert.equal(reviewed.review.comparisonEligible, false);
  assert.equal(reviewed.review.verificationStatus, "unverified");
});
