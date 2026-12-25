// Server-side domain boundary. Never build the trusted catalog or bindings
// from a browser/provider payload. No database or legacy localStorage writes.
import { createHash } from "node:crypto";
import { measurementProtocolVersion, type Catalog, type MeasurementSet, type ProductSelection } from "../catalog/model";
import { getFitScoreMeasurements } from "../catalog/validation";
import { normalizeLabel } from "../catalog/labels";
import { isRetrievalTimestamp } from "../measurements/input";
import type { MeasurementKey as CatalogKey } from "../measurements/model";
import type { Measurements } from "../fit-profile/profile";
import { productMeasurementKeys, type MeasurementKey } from "../product-storage";
import { parsePilotQuery, permitsSourceOperation } from "./lookup-pilot";
import type { PilotTableReview } from "./pilot-size-review";

// An independently reviewed record from the trusted catalog. Discovery and
// customer confirmation cannot create this record or mark its set verified.
export type VerifiedPilotBinding = Readonly<{
  id: string;
  sourceId: string;
  candidateId: string;
  productUrl: string;
  tableVersion: string;
  originalUnit: "cm" | "inch";
  sizeLabel: string;
  selection: ProductSelection;
  set: MeasurementSet;
}>;

export type PrivatePilotReference = Readonly<{
  ownerId: string;
  bindingId: string;
  sourceId: string;
  candidateId: string;
  productUrl: string;
  tableVersion: string;
  originalUnit: "cm" | "inch";
  sizeLabel: string;
  measurementSetId: string;
  measurementFingerprint: string;
  retrievedAt: string;
}>;

type Failure = { ok: false; reason: "invalid_owner" | "confirmation_required" | "permission_required" |
  "binding_mismatch" | "unverified_measurements" | "measurement_mismatch" | "version_conflict" };

type VerifiedValues = { ok: true; measurementsCm: Measurements } | Failure;
type SaveResult = { ok: true; reference: PrivatePilotReference } | Failure;

const mapping: Partial<Record<CatalogKey, MeasurementKey>> = {
  waist_flat_width: "waist", hip_flat_width: "hip", thigh_flat_width: "thigh",
  rise: "rise", hem_flat_width: "hem", pants_length: "length",
};

const fail = (reason: Failure["reason"]): Failure => ({ ok: false, reason });
const nonblank = (value: string) => typeof value === "string" && value.trim().length > 0;

function validUrl(url: string): boolean {
  const parsed = parsePilotQuery(url);
  return parsed?.kind === "url" && parsed.url === url && !new URL(url).search;
}

function verifiedValues(catalog: Catalog, binding: VerifiedPilotBinding): VerifiedValues {
  const sources = catalog.sources.filter((source) => source.id === binding.sourceId);
  if (sources.length !== 1) return fail("binding_mismatch");
  const source = sources[0];
  // Private storage and later comparison are distinct permissions. Require
  // all three for this reusable wardrobe reference; no public publication.
  if (!permitsSourceOperation(source, "store") || !permitsSourceOperation(source, "reuse") ||
      !permitsSourceOperation(source, "display")) return fail("permission_required");
  const sizes = catalog.sizes.filter((size) => size.id === binding.selection.sizeId);
  if (!nonblank(binding.id) || !nonblank(binding.candidateId) || !nonblank(binding.tableVersion) ||
      !validUrl(binding.productUrl) || (binding.originalUnit !== "cm" && binding.originalUnit !== "inch") ||
      !nonblank(binding.sizeLabel) || sizes.length !== 1 || normalizeLabel(sizes[0].label) !== normalizeLabel(binding.sizeLabel) ||
      binding.set.sourceId !== binding.sourceId || binding.set.category !== "pants")
    return fail("binding_mismatch");
  const verified = getFitScoreMeasurements(catalog, binding.selection, binding.set);
  if (!verified.ok) return fail("unverified_measurements");
  const measurementsCm: Measurements = {};
  for (const value of verified.values) {
    const key = mapping[value.key];
    if (!key) continue; // Never convert circumference or inseam into flat widths or total length.
    const rounded = Math.round(value.normalizedCm * 10000) / 10000;
    if (value.rawUnit !== binding.originalUnit || rounded <= 0 || rounded > 300)
      return fail("measurement_mismatch");
    measurementsCm[key] = rounded;
  }
  if (Object.keys(measurementsCm).length < 3) return fail("measurement_mismatch");
  return { ok: true, measurementsCm };
}

function fingerprint(binding: VerifiedPilotBinding, measurementsCm: Measurements): string {
  const { brandId, productId, variantId, sizeId } = binding.selection;
  return createHash("sha256").update(JSON.stringify([
    brandId, productId, variantId, sizeId, ...productMeasurementKeys.map((key) => measurementsCm[key] ?? null),
  ])).digest("hex");
}

function sameMeasurements(expected: Measurements, actual: Measurements): boolean {
  return Object.keys(expected).length === Object.keys(actual).length &&
    productMeasurementKeys.every((key) => expected[key] === actual[key]);
}

export function preparePrivatePilotReference(
  authenticatedOwnerId: string,
  review: PilotTableReview,
  catalog: Catalog,
  binding: VerifiedPilotBinding,
  confirmation: Readonly<{ bindingId: string; fitsWell: boolean; measurementsConfirmed: boolean }>,
): SaveResult {
  if (!nonblank(authenticatedOwnerId)) return fail("invalid_owner");
  if (confirmation.bindingId !== binding.id || confirmation.fitsWell !== true || confirmation.measurementsConfirmed !== true)
    return fail("confirmation_required");
  if (review.candidate.origin !== "external" || review.candidate.category !== "pants" ||
      review.sourceId !== binding.sourceId || review.candidate.sourceId !== binding.sourceId ||
      review.candidate.id !== binding.candidateId || review.candidate.url !== binding.productUrl ||
      review.selectedSize.sizeLabel !== binding.sizeLabel || review.tableVersion !== binding.tableVersion ||
      review.originalUnit !== binding.originalUnit || review.protocolVersion !== measurementProtocolVersion ||
      !isRetrievalTimestamp(review.retrievedAt)) return fail("binding_mismatch");
  const verified = verifiedValues(catalog, binding);
  if (!verified.ok) return verified;
  if (!sameMeasurements(verified.measurementsCm, review.selectedSize.measurementsCm)) return fail("measurement_mismatch");
  return { ok: true, reference: {
    ownerId: authenticatedOwnerId, bindingId: binding.id,
    sourceId: binding.sourceId, candidateId: binding.candidateId, productUrl: binding.productUrl,
    tableVersion: binding.tableVersion, originalUnit: binding.originalUnit, sizeLabel: binding.sizeLabel,
    measurementSetId: binding.set.id, measurementFingerprint: fingerprint(binding, verified.measurementsCm),
    retrievedAt: review.retrievedAt,
  } };
}

/** Must be called with the current trusted catalog and binding on every use.
 * Do not copy these measurements to the legacy provenance-free fit profile.
 */
export function resolvePrivatePilotReference(
  authenticatedOwnerId: string, reference: PrivatePilotReference, catalog: Catalog, binding: VerifiedPilotBinding,
): VerifiedValues {
  if (!nonblank(authenticatedOwnerId) || reference.ownerId !== authenticatedOwnerId) return fail("invalid_owner");
  if (reference.bindingId !== binding.id || reference.sourceId !== binding.sourceId ||
      reference.candidateId !== binding.candidateId || reference.productUrl !== binding.productUrl ||
      reference.tableVersion !== binding.tableVersion || reference.originalUnit !== binding.originalUnit ||
      reference.sizeLabel !== binding.sizeLabel || reference.measurementSetId !== binding.set.id ||
      !isRetrievalTimestamp(reference.retrievedAt)) return fail("binding_mismatch");
  const verified = verifiedValues(catalog, binding);
  if (!verified.ok) return verified;
  if (reference.measurementFingerprint !== fingerprint(binding, verified.measurementsCm)) return fail("measurement_mismatch");
  return verified;
}

/** Pure save decision for an owner-scoped repository. Production must apply
 * it transactionally with a unique constraint on the logical version key.
 * A later version is separate; repeated retrieval never overwrites history.
 */
export function planPrivatePilotReferenceSave(
  reference: PrivatePilotReference, existing: readonly PrivatePilotReference[],
): { ok: true; action: "insert" | "unchanged"; reference: PrivatePilotReference } | Failure {
  if (!nonblank(reference.ownerId) || existing.some((row) => row.ownerId !== reference.ownerId))
    return fail("invalid_owner");
  const sameVersion = existing.filter((row) => row.sourceId === reference.sourceId &&
    row.candidateId === reference.candidateId && normalizeLabel(row.sizeLabel) === normalizeLabel(reference.sizeLabel) &&
    row.tableVersion === reference.tableVersion);
  if (sameVersion.length > 1) return fail("version_conflict");
  const prior = sameVersion[0];
  if (!prior) return { ok: true, action: "insert", reference };
  if (prior.bindingId !== reference.bindingId || prior.measurementSetId !== reference.measurementSetId ||
      prior.measurementFingerprint !== reference.measurementFingerprint ||
      prior.productUrl !== reference.productUrl || prior.originalUnit !== reference.originalUnit ||
      prior.sizeLabel !== reference.sizeLabel) return fail("version_conflict");
  return { ok: true, action: "unchanged", reference: prior };
}
