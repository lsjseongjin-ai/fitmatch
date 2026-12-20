import type { ProductSource } from "../catalog/model";
import { measurementProtocolVersion } from "../catalog/model";
import { normalizeLabel } from "../catalog/labels";
import { isRetrievalTimestamp } from "../measurements/input";
import { permitsSourceOperation, type PilotCandidate, type PilotResult } from "./lookup-pilot";
import { parseSizeTable, type TableSize } from "./table";
import { parseCsv } from "../seller-import/csv";

export type PilotSelection = Readonly<{
  candidateId: string;
  sourceId?: string;
  purchasedSize: string;
}>;

type SelectionResult =
  | { ok: true; candidate: PilotCandidate; sizeLabel: string; comparisonEligible: false }
  | { ok: false; reason: "no_candidates" | "candidate_unconfirmed" | "size_unavailable" };

export function selectPilotSize(result: PilotResult, selection: PilotSelection): SelectionResult {
  if (result.status !== "confirmation_required") return { ok: false, reason: "no_candidates" };
  // IDs from different sources may collide. Never silently choose the first.
  const matches = result.candidates.filter((candidate) =>
    candidate.id === selection.candidateId && candidate.sourceId === selection.sourceId);
  if (matches.length !== 1) return { ok: false, reason: "candidate_unconfirmed" };
  const candidate = matches[0];
  const sizeMatches = candidate.sizeLabels.filter((label) =>
    normalizeLabel(label) === normalizeLabel(selection.purchasedSize));
  if (sizeMatches.length !== 1) return { ok: false, reason: "size_unavailable" };
  return { ok: true, candidate, sizeLabel: sizeMatches[0], comparisonEligible: false };
}

export type PilotTableReview = Readonly<{
  candidate: PilotCandidate;
  selectedSize: TableSize;
  originalUnit: "cm" | "inch";
  tableVersion: string;
  retrievedAt: string;
  sourceId: string;
  protocolVersion: typeof measurementProtocolVersion;
  // This is a transient review draft, not an approved catalog measurement.
  comparisonEligible: false;
  verificationStatus: "unverified";
}>;

type ReviewResult =
  | { ok: true; review: PilotTableReview }
  | { ok: false; reason: "no_candidates" | "candidate_unconfirmed" | "size_unavailable" |
    "source_mismatch" | "permission_required" | "unsupported_category" |
    "invalid_table_metadata" | "invalid_table" | "table_size_conflict" | "size_missing_from_table" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The interactive parser accepts short labels for manual confirmation. An
// external import requires explicit garment measurement methods instead.
const allowedHeaders = new Set([
  "사이즈", "SIZE", "허리단면", "WAISTFLAT", "엉덩이단면", "HIPFLAT",
  "허벅지단면", "THIGHFLAT", "앞밑위", "밑위", "RISE", "밑단단면",
  "HEMFLAT", "총장", "바지총장", "OUTSEAM",
]);

function hasExplicitHeaders(text: string): boolean {
  if (text.length > 50000) return false;
  const clean = text.replace(/^\uFEFF/, "").replace(/^(?:[ \t]*\r?\n)+/, "");
  const parsed = clean.includes("\t") ? null : parseCsv(clean, 101);
  const headers = parsed === null
    ? clean.split(/\r?\n/, 1)[0].split("\t")
    : parsed.ok ? parsed.rows[0]?.fields : undefined;
  return Boolean(headers?.length && headers.every((header) =>
    allowedHeaders.has(normalizeLabel(header).replace(/\s/g, ""))));
}

/**
 * A provider adapter supplies an already-retrieved table plus its identity
 * envelope. The source policy and lookup result must come from trusted
 * server state, not the client. No network, persistent storage, or comparison
 * authorization is performed here; the envelope itself is not proof that
 * the underlying measurements are correct.
 */
export function preparePilotTableReview(
  result: PilotResult,
  selection: PilotSelection,
  trustedSource: ProductSource,
  raw: unknown,
): ReviewResult {
  const selected = selectPilotSize(result, selection);
  if (!selected.ok) return selected;
  const { candidate, sizeLabel } = selected;
  if (candidate.origin !== "external" || candidate.sourceId !== trustedSource.id ||
      !candidate.url || !isRecord(raw) || raw.sourceId !== trustedSource.id ||
      raw.candidateId !== candidate.id || raw.productUrl !== candidate.url) {
    return { ok: false, reason: "source_mismatch" };
  }
  if (!permitsSourceOperation(trustedSource, "lookup") ||
      !permitsSourceOperation(trustedSource, "display")) {
    return { ok: false, reason: "permission_required" };
  }
  // Start with the already-supported pants measurement parser; upper-body
  // discovery remains available without inventing a conversion for it.
  if (candidate.category !== "pants" || raw.category !== candidate.category) {
    return { ok: false, reason: "unsupported_category" };
  }
  const { unit, tableVersion, retrievedAt, table } = raw;
  if ((unit !== "cm" && unit !== "inch") || raw.measurementKind !== "garment" ||
      raw.protocolVersion !== measurementProtocolVersion ||
      typeof tableVersion !== "string" || !tableVersion.trim() || tableVersion.length > 200 ||
      typeof retrievedAt !== "string" || !isRetrievalTimestamp(retrievedAt)) {
    return { ok: false, reason: "invalid_table_metadata" };
  }
  if (typeof table !== "string" || !hasExplicitHeaders(table)) {
    return { ok: false, reason: "invalid_table" };
  }
  const parsed = parseSizeTable(table, unit);
  if (!parsed.ok) return { ok: false, reason: "invalid_table" };
  // Do not map S/M or 030/30 by arithmetic or assume conflicting rows were
  // for another season. A subset of advertised sizes is allowed for review.
  const knownSizes = new Set(candidate.sizeLabels.map(normalizeLabel));
  if (parsed.sizes.some((row) => !knownSizes.has(normalizeLabel(row.sizeLabel)))) {
    return { ok: false, reason: "table_size_conflict" };
  }
  const matched = parsed.sizes.filter((row) => normalizeLabel(row.sizeLabel) === normalizeLabel(sizeLabel));
  if (matched.length !== 1) return { ok: false, reason: "size_missing_from_table" };
  return { ok: true, review: {
    candidate, selectedSize: { ...matched[0], sizeLabel }, originalUnit: unit,
    tableVersion, retrievedAt, sourceId: trustedSource.id, protocolVersion: measurementProtocolVersion,
    comparisonEligible: false, verificationStatus: "unverified",
  } };
}
