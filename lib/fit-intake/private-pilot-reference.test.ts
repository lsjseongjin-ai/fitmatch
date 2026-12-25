import assert from "node:assert/strict";
import { test } from "node:test";
import { measurementProtocolVersion, type Catalog, type ProductSource, type ProductSelection, type MeasurementSet } from "../catalog/model";
import type { MeasurementValue, MeasurementKey } from "../measurements/model";
import type { PilotTableReview } from "./pilot-size-review";
import { preparePrivatePilotReference, resolvePrivatePilotReference, planPrivatePilotReferenceSave, type VerifiedPilotBinding } from "./private-pilot-reference";

const url = "https://seller.example.invalid/denim";
const source: ProductSource = {
  id: "source", provider: "Synthetic seller", kind: "external_lookup", method: "api",
  externalId: "fixture", checkedAt: "2026-12-20T00:00:00Z", permissionEvidence: "fixture only",
  verificationStatus: "verified", permissions: { lookup: "allowed", store: "allowed", reuse: "allowed", display: "allowed" },
};
const selection: ProductSelection = { brandId: "brand", productId: "product", variantId: "variant", sizeId: "size" };
const identity = { id: "record", sourceId: source.id, selection };
const catalog: Catalog = {
  brands: [{ id: "brand", name: "Example", verifiedAliases: [] }],
  products: [{ id: "product", brandId: "brand", modelName: "Denim", category: "pants" }],
  variants: [{ id: "variant", productId: "product", color: "blue" }],
  sizes: [{ id: "size", variantId: "variant", label: "27" }],
  sources: [source], sellers: [], trustedIdentityRecords: [identity],
};
function value(key: MeasurementKey, cm: number): MeasurementValue {
  return { key, method: "flat_width", rawLabel: key, rawValue: cm, rawUnit: "cm", normalizedCm: cm, sequence: null, status: "normalized" };
}
const values = [value("waist_flat_width", 35), value("hip_flat_width", 48), value("thigh_flat_width", 30)];
const set: MeasurementSet = {
  id: "set1", productSizeId: "size", category: "pants", measurementKind: "garment",
  protocolVersion: measurementProtocolVersion, verificationStatus: "verified", sourceId: source.id,
  identityMatch: { sourceId: source.id, selection, status: "confirmed", confirmation: "automatic", evidence: {
    brand: { kind: "verified_identifier", resolvedId: "brand", reference: identity.id },
    model: { kind: "verified_identifier", resolvedId: "product", reference: identity.id },
    variant: { kind: "verified_identifier", resolvedId: "variant", reference: identity.id },
    size: { kind: "verified_identifier", resolvedId: "size", reference: identity.id },
  } },
  values,
};
const binding: VerifiedPilotBinding = { id: "binding1", sourceId: source.id, candidateId: "denim-2026",
  productUrl: url, tableVersion: "1", originalUnit: "cm", sizeLabel: "27", selection, set };
const review: PilotTableReview = {
  candidate: { id: binding.candidateId, sourceId: source.id, origin: "external", dataKind: "external_unverified",
    comparisonEligible: false, brand: "Example", name: "Denim", category: "pants", url, sizeLabels: ["27"] },
  selectedSize: { sizeLabel: "27", measurementsCm: { waist: 35, hip: 48, thigh: 30 } },
  originalUnit: "cm", sourceId: source.id, tableVersion: "1", retrievedAt: "2026-12-20T01:00:00Z",
  protocolVersion: measurementProtocolVersion, comparisonEligible: false, verificationStatus: "unverified",
};
const confirmation = { bindingId: binding.id, fitsWell: true, measurementsConfirmed: true };
function saved() {
  const result = preparePrivatePilotReference("owner", review, catalog, binding, confirmation);
  assert.ok(result.ok);
  return result.reference;
}

test("verified external reference stores provenance and owner but not duplicate measurements", () => {
  const reference = saved();
  assert.equal(reference.ownerId, "owner");
  assert.equal(reference.tableVersion, "1");
  assert.equal(reference.retrievedAt, review.retrievedAt);
  assert.equal(reference.measurementSetId, set.id);
  assert.equal("measurementsCm" in reference, false);
  assert.deepEqual(resolvePrivatePilotReference("owner", reference, catalog, binding),
    { ok: true, measurementsCm: review.selectedSize.measurementsCm });
});

test("user fit and measurement confirmation are both required but insufficient alone", () => {
  for (const c of [{ ...confirmation, fitsWell: false }, { ...confirmation, measurementsConfirmed: false },
    { ...confirmation, bindingId: "different" }])
    assert.deepEqual(preparePrivatePilotReference("owner", review, catalog, binding, c), { ok: false, reason: "confirmation_required" });
  assert.deepEqual(preparePrivatePilotReference("owner", review, catalog,
    { ...binding, set: { ...set, verificationStatus: "unverified" } }, confirmation),
    { ok: false, reason: "unverified_measurements" });
  assert.deepEqual(preparePrivatePilotReference("owner", review, { ...catalog, trustedIdentityRecords: [] }, binding, confirmation),
    { ok: false, reason: "unverified_measurements" });
});

test("store, reuse, display permissions must be independently approved and rechecked", () => {
  const ref = saved();
  for (const operation of ["store", "reuse", "display"] as const) {
    const changed: Catalog = { ...catalog, sources: [{ ...source, permissions: { ...source.permissions, [operation]: "denied" } }] };
    assert.deepEqual(preparePrivatePilotReference("owner", review, changed, binding, confirmation), { ok: false, reason: "permission_required" });
    assert.deepEqual(resolvePrivatePilotReference("owner", ref, changed, binding), { ok: false, reason: "permission_required" });
  }
  const unknownSource: Catalog = { ...catalog, sources: [{ ...source, verificationStatus: "unverified" }] };
  assert.deepEqual(resolvePrivatePilotReference("owner", ref, unknownSource, binding), { ok: false, reason: "unverified_measurements" });
});

test("candidate, product URL, size, source, unit and table version must match verified binding", () => {
  for (const changed of [
    { ...binding, candidateId: "other" }, { ...binding, productUrl: url + "-other" },
    { ...binding, sizeLabel: "28" }, { ...binding, sourceId: "other" },
    { ...binding, tableVersion: "2" }, { ...binding, originalUnit: "inch" as const },
  ]) assert.deepEqual(preparePrivatePilotReference("owner", review, catalog, changed, confirmation), { ok: false, reason: "binding_mismatch" });
});

test("reviewed values must exactly match the independently verified table row", () => {
  for (const measurementsCm of [{ waist: 36, hip: 48, thigh: 30 }, { waist: 35, hip: 48 }, { waist: 35, hip: 48, thigh: 30, hem: 22 }])
    assert.deepEqual(preparePrivatePilotReference("owner", { ...review, selectedSize: { sizeLabel: "27", measurementsCm } }, catalog, binding, confirmation),
      { ok: false, reason: "measurement_mismatch" });
  const circumference: MeasurementValue = { ...value("waist_circumference", 70), method: "circumference" };
  assert.deepEqual(preparePrivatePilotReference("owner", review, catalog,
    { ...binding, set: { ...set, values: [circumference, ...values.slice(1)] } }, confirmation),
    { ok: false, reason: "measurement_mismatch" });
});

test("another account or changed measurement content cannot use saved reference", () => {
  const ref = saved();
  assert.deepEqual(resolvePrivatePilotReference("other", ref, catalog, binding), { ok: false, reason: "invalid_owner" });
  assert.deepEqual(resolvePrivatePilotReference("owner", ref, catalog, { ...binding, set: { ...set, id: "new-set" } }),
    { ok: false, reason: "binding_mismatch" });
  assert.deepEqual(resolvePrivatePilotReference("owner", ref, catalog,
    { ...binding, set: { ...set, values: [value("waist_flat_width", 36), ...values.slice(1)] } }),
    { ok: false, reason: "measurement_mismatch" });
});

test("save retries preserve original retrieval date and version conflict never overwrites", () => {
  const reference = saved();
  assert.deepEqual(planPrivatePilotReferenceSave(reference, []), { ok: true, action: "insert", reference });
  assert.deepEqual(planPrivatePilotReferenceSave({ ...reference, retrievedAt: "2026-12-20T02:00:00Z" }, [reference]),
    { ok: true, action: "unchanged", reference });
  assert.deepEqual(planPrivatePilotReferenceSave({ ...reference, measurementFingerprint: "different" }, [reference]),
    { ok: false, reason: "version_conflict" });
  assert.deepEqual(planPrivatePilotReferenceSave(reference, [reference, reference]), { ok: false, reason: "version_conflict" });
  const newer = { ...reference, bindingId: "binding2", tableVersion: "2" };
  assert.deepEqual(planPrivatePilotReferenceSave(newer, [reference]), { ok: true, action: "insert", reference: newer });
  assert.deepEqual(planPrivatePilotReferenceSave(reference, [{ ...reference, ownerId: "other" }]), { ok: false, reason: "invalid_owner" });
});
