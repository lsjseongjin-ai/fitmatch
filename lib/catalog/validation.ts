import { measurementDefinitionFor } from "../measurements/definitions";
import { isRetrievalTimestamp, normalizeMeasurementToCm, parseMeasurementValue } from "../measurements/input";
import type { MeasurementKey, MeasurementMethod, MeasurementUnit, MeasurementValue } from "../measurements/model";
import { measurementProtocolVersion } from "./model";
import type {
  Catalog,
  MeasurementSet,
  ProductIdentityMatch,
  ProductSelection,
  ProductSource,
  SellerListing,
  WardrobeItem,
} from "./model";

const identityFields = [
  ["brand", "brandId"],
  ["model", "productId"],
  ["variant", "variantId"],
  ["size", "sizeId"],
] as const;

type ValidationReason =
  | "invalid_selection"
  | "invalid_source"
  | "identity_unconfirmed"
  | "identity_conflict"
  | "insufficient_identity_evidence"
  | "trusted_identity_unavailable"
  | "invalid_wardrobe_item"
  | "input_identity_mismatch"
  | "purchase_size_mismatch"
  | "source_url_mismatch"
  | "invalid_listing"
  | "seller_source_mismatch"
  | "missing_measurements"
  | "measurement_target_mismatch"
  | "unverified_measurements"
  | "unverified_source"
  | "reuse_not_allowed"
  | "incompatible_measurement_protocol"
  | "invalid_measurement"
  | "duplicate_measurement";

type ValidationFailure = { ok: false; reason: ValidationReason };
type ValidationResult = { ok: true } | ValidationFailure;

type FitScoreMeasurement = Readonly<MeasurementValue & {
  key: MeasurementKey;
  method: MeasurementMethod;
  rawValue: string | number;
  rawUnit: MeasurementUnit;
  normalizedCm: number;
  status: "normalized";
}>;

type FitScoreMeasurementsResult = { ok: true; values: readonly FitScoreMeasurement[] } | ValidationFailure;

function fail(reason: ValidationReason): ValidationFailure {
  return { ok: false, reason };
}

function isNonBlank(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function findUnique<T extends { id: string }>(records: readonly T[], id: string): T | undefined {
  if (!isNonBlank(id)) return undefined;
  const matches = records.filter((record) => record.id === id);
  return matches.length === 1 ? matches[0] : undefined;
}

function resolveSelection(catalog: Catalog, selection: ProductSelection) {
  const brand = findUnique(catalog.brands, selection.brandId);
  const product = findUnique(catalog.products, selection.productId);
  const variant = findUnique(catalog.variants, selection.variantId);
  const size = findUnique(catalog.sizes, selection.sizeId);
  if (
    !brand || !isNonBlank(brand.name) || product?.brandId !== brand.id || !isNonBlank(product.modelName) ||
    variant?.productId !== product.id || size?.variantId !== variant.id || !isNonBlank(size.label)
  ) {
    return undefined;
  }
  return { brand, product, size };
}

function sameSelection(first: ProductSelection, second: ProductSelection): boolean {
  return identityFields.every(([, field]) => first[field] === second[field]);
}

function normalizeLabel(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toUpperCase();
}

function normalizeHttpUrl(value: string | undefined): string | undefined {
  if (!isNonBlank(value)) return undefined;
  try {
    const url = new URL(value);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) {
      return url.href;
    }
  } catch {
    return undefined;
  }
}

function isIdentifiableSource(catalog: Catalog, source: ProductSource): boolean {
  if (!isNonBlank(source.provider)) return false;
  if (source.kind === "seller_provided") return findUnique(catalog.sellers, source.sellerId) !== undefined;
  return source.kind === "external_lookup" && (isNonBlank(source.externalId) || normalizeHttpUrl(source.url) !== undefined);
}

function validateIdentitySelection(catalog: Catalog, match: ProductIdentityMatch): ValidationResult {
  if (match.status === "conflict") return fail("identity_conflict");
  if (match.status !== "confirmed" || (match.confirmation !== "automatic" && match.confirmation !== "user")) {
    return fail("identity_unconfirmed");
  }
  if (!resolveSelection(catalog, match.selection)) return fail("invalid_selection");

  const source = findUnique(catalog.sources, match.sourceId);
  if (!source || !isIdentifiableSource(catalog, source)) return fail("invalid_source");

  for (const [level, field] of identityFields) {
    const evidence = match.evidence?.[level];
    if (!evidence || !isNonBlank(evidence.reference)) return fail("insufficient_identity_evidence");
    if (evidence.resolvedId !== match.selection[field]) return fail("identity_conflict");
    if (evidence.kind !== "verified_identifier" && !(match.confirmation === "user" && evidence.kind === "user_confirmation")) {
      return fail("insufficient_identity_evidence");
    }
  }
  return { ok: true };
}

// The caller supplies the catalog independently of the untrusted identity claim.
export function validateProductIdentityMatch(catalog: Catalog, match: ProductIdentityMatch): ValidationResult {
  const selection = validateIdentitySelection(catalog, match);
  if (!selection.ok) return selection;
  if (match.confirmation !== "automatic") return fail("identity_unconfirmed");

  const recordId = match.evidence.model?.reference;
  const record = recordId ? findUnique(catalog.trustedIdentityRecords ?? [], recordId) : undefined;
  if (!record || identityFields.some(([level]) => match.evidence[level]?.reference !== record.id)) {
    return fail("trusted_identity_unavailable");
  }
  if (record.sourceId !== match.sourceId || !sameSelection(record.selection, match.selection)) {
    return fail("identity_conflict");
  }
  return { ok: true };
}

export function validateWardrobeItem(catalog: Catalog, item: WardrobeItem): ValidationResult {
  if (!isNonBlank(item.id) || !isNonBlank(item.ownerId) || !isNonBlank(item.purchasedSizeLabel)) {
    return fail("invalid_wardrobe_item");
  }
  const { input, identityMatch } = item;
  const inputUrl = input.kind === "url" ? normalizeHttpUrl(input.url) : undefined;
  if (input.kind === "url" ? !inputUrl : !isNonBlank(input.brand) || !isNonBlank(input.productName)) {
    return fail("invalid_wardrobe_item");
  }
  if (!identityMatch) return { ok: true };

  const identity = identityMatch.confirmation === "user"
    ? validateIdentitySelection(catalog, identityMatch)
    : validateProductIdentityMatch(catalog, identityMatch);
  if (!identity.ok) return identity;
  const resolved = resolveSelection(catalog, identityMatch.selection);
  if (!resolved) return fail("invalid_selection");
  const { brand, product, size } = resolved;
  if (normalizeLabel(item.purchasedSizeLabel) !== normalizeLabel(size.label)) {
    return fail("purchase_size_mismatch");
  }
  if (input.kind === "name" && identityMatch.confirmation === "automatic") {
    const exactLabel = (value: string | undefined, inputValue: string) =>
      isNonBlank(value) && normalizeLabel(value) === normalizeLabel(inputValue);
    const brandMatches = [brand.name, ...brand.verifiedAliases].some((label) => exactLabel(label, input.brand));
    const modelMatches = [product.modelName, product.modelCode].some((label) => exactLabel(label, input.productName));
    if (!brandMatches || !modelMatches) return fail("input_identity_mismatch");
  }
  if (inputUrl && inputUrl !== normalizeHttpUrl(findUnique(catalog.sources, identityMatch.sourceId)?.url)) {
    return fail("source_url_mismatch");
  }
  return { ok: true };
}

export function validateSellerListing(catalog: Catalog, listing: SellerListing): ValidationResult {
  const { price, stock } = listing;
  if (
    !isNonBlank(listing.id) || !Number.isFinite(price.amount) || price.amount < 0 ||
    !/^[A-Z]{3}$/.test(price.currency) || (stock !== null && (!Number.isSafeInteger(stock) || stock < 0)) ||
    !normalizeHttpUrl(listing.purchaseUrl)
  ) {
    return fail("invalid_listing");
  }
  if (!resolveSelection(catalog, listing.selection)) return fail("invalid_selection");
  const source = findUnique(catalog.sources, listing.sourceId);
  if (!source || !isIdentifiableSource(catalog, source)) return fail("invalid_source");
  if (source.kind !== "seller_provided" || source.sellerId !== listing.sellerId) return fail("seller_source_mismatch");
  return { ok: true };
}

function hasReusePermission(source: ProductSource): boolean {
  if (source.permissions.reuse !== "allowed") return false;
  if (source.kind === "seller_provided") return true;
  return isNonBlank(source.permissionEvidence) && isNonBlank(source.checkedAt) && isRetrievalTimestamp(source.checkedAt);
}

function isNormalizedMeasurement(value: MeasurementValue): value is FitScoreMeasurement {
  if (
    value.status !== "normalized" || !isNonBlank(value.key) || !isNonBlank(value.method) ||
    !isPositiveNumber(value.normalizedCm) || (value.rawUnit !== "cm" && value.rawUnit !== "inch") ||
    !isNonBlank(value.rawLabel)
  ) return false;

  const { numericValue, rawUnit } = parseMeasurementValue(value.rawValue, value.rawUnit);
  return isPositiveNumber(numericValue) && rawUnit === value.rawUnit &&
    normalizeMeasurementToCm(numericValue, rawUnit) === value.normalizedCm;
}

// This checks one size's inputs. A comparison still needs compatible sets and enough shared measurements.
export function getFitScoreMeasurements(
  catalog: Catalog,
  selection: ProductSelection,
  set?: MeasurementSet,
): FitScoreMeasurementsResult {
  const resolved = resolveSelection(catalog, selection);
  if (!resolved) return fail("invalid_selection");
  if (!set || set.values.length === 0) return fail("missing_measurements");
  if (!isNonBlank(set.id)) return fail("invalid_measurement");
  if (
    set.productSizeId !== resolved.size.id || set.sourceId !== set.identityMatch.sourceId ||
    !sameSelection(set.identityMatch.selection, selection)
  ) {
    return fail("measurement_target_mismatch");
  }

  const identity = validateProductIdentityMatch(catalog, set.identityMatch);
  if (!identity.ok) return identity;
  if (set.verificationStatus !== "verified") return fail("unverified_measurements");

  const source = findUnique(catalog.sources, set.sourceId);
  if (!source || source.verificationStatus !== "verified") return fail("unverified_source");
  if (!hasReusePermission(source)) return fail("reuse_not_allowed");
  if (set.category !== resolved.product.category || set.protocolVersion !== measurementProtocolVersion || set.measurementKind !== "garment") {
    return fail("incompatible_measurement_protocol");
  }

  const values: FitScoreMeasurement[] = [];
  const keys = new Set<MeasurementKey>();
  for (const value of set.values) {
    if (value.key !== null) {
      if (keys.has(value.key)) return fail("duplicate_measurement");
      keys.add(value.key);
    }
    if (value.status !== "normalized") continue;
    if (!isNormalizedMeasurement(value) || measurementDefinitionFor(set.category, value.key)?.method !== value.method) {
      return fail("invalid_measurement");
    }
    values.push(value);
  }
  return values.length > 0 ? { ok: true, values } : fail("missing_measurements");
}
