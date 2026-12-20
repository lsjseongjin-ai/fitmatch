import type { ProductSource } from "../catalog/model";
import { normalizeLabel } from "../catalog/labels";
import { isRetrievalTimestamp } from "../measurements/input";
import type { CatalogCategory } from "../measurements/definitions";

export type LookupQuery =
  | { kind: "name"; text: string }
  | { kind: "url"; url: string };

export type LookupCandidate = Readonly<{
  id: string;
  brand: string;
  name: string;
  category: CatalogCategory;
  url?: string;
  modelCode?: string;
  variantLabel?: string;
  sizeLabels: readonly string[];
}>;

export type LocalLookupCandidate = LookupCandidate & Readonly<{
  dataKind: "demo" | "seller_provided";
}>;

export type PilotCandidate = LookupCandidate & Readonly<{
  origin: "internal" | "external";
  sourceId?: string;
  dataKind: LocalLookupCandidate["dataKind"] | "external_unverified";
  // Discovery alone never confirms identity or authorizes measurements.
  comparisonEligible: false;
}>;

type Operation = keyof ProductSource["permissions"];

// The policy must come from the trusted server/operator, never a request or
// provider payload. Permissions are independent of measurement verification.
export function permitsSourceOperation(source: ProductSource, operation: Operation): boolean {
  return source.permissions[operation] === "allowed" &&
    Boolean(source.permissionEvidence?.trim()) &&
    typeof source.checkedAt === "string" && isRetrievalTimestamp(source.checkedAt);
}

export function parsePilotQuery(raw: string): LookupQuery | null {
  const text = raw.trim();
  if (!text || text.length > 1000) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    url.hash = "";
    return { kind: "url", url: url.href };
  } catch {
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(text)) return null;
    return { kind: "name", text };
  }
}

export type PilotProvider = Readonly<{
  source: ProductSource;
  // Exact, operator-approved HTTPS origins; never derived from user input.
  origins: readonly string[];
  supportsNameSearch: boolean;
  // No live transport is implemented here. Providers must separately enforce
  // destination/DNS/redirect, timeout and response-size controls.
  search: (query: LookupQuery) => Promise<unknown>;
}>;

export type PilotResult =
  | { status: "invalid_query" | "not_found" | "permission_required" | "source_failed"; candidates: readonly [] }
  | { status: "confirmation_required"; candidates: readonly PilotCandidate[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textValue(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 500;
}

function approvedUrl(value: string, origins: readonly string[]): string | null {
  const parsed = parsePilotQuery(value);
  if (parsed?.kind !== "url") return null;
  const url = new URL(parsed.url);
  // The pilot does not send or display arbitrary query strings (which may
  // contain tracking or private tokens). Path-based URLs only.
  if (url.search || !origins.includes(url.origin)) return null;
  // Avoid literal IPs and single-label/local domains. Actual network safety
  // (including DNS rebinding) is a separate transport-layer requirement.
  if (!url.hostname.includes(".") || /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname) ||
      /(?:\.localhost|\.local|\.internal)$/.test(url.hostname)) return null;
  return url.href;
}

function validCandidate(value: unknown): LookupCandidate | null {
  if (!isRecord(value) || !textValue(value.id) || !textValue(value.brand) ||
      !textValue(value.name) ||
      (value.category !== "pants" && value.category !== "short_sleeve_tshirt" && value.category !== "jacket") ||
      !Array.isArray(value.sizeLabels) || value.sizeLabels.length > 100 ||
      !value.sizeLabels.every(textValue) ||
      new Set(value.sizeLabels.map(normalizeLabel)).size !== value.sizeLabels.length) return null;
  if (value.url !== undefined && !textValue(value.url)) return null;
  if (value.modelCode !== undefined && !textValue(value.modelCode)) return null;
  if (value.variantLabel !== undefined && !textValue(value.variantLabel)) return null;
  return {
    id: value.id, brand: value.brand, name: value.name, category: value.category,
    sizeLabels: value.sizeLabels.map((label: string) => label.trim()),
    ...(value.url === undefined ? {} : { url: value.url }),
    ...(value.modelCode === undefined ? {} : { modelCode: value.modelCode }),
    ...(value.variantLabel === undefined ? {} : { variantLabel: value.variantLabel }),
  };
}

function matchesName(candidate: LookupCandidate, query: string): boolean {
  const searchable = normalizeLabel([candidate.brand, candidate.name, candidate.modelCode, candidate.variantLabel].join(" "));
  return normalizeLabel(query).split(/\s+/).every((term) => searchable.includes(term));
}

function externalCandidates(raw: unknown, query: LookupQuery, provider: PilotProvider): PilotCandidate[] | null {
  if (!Array.isArray(raw) || raw.length > 30) return null;
  const candidates: PilotCandidate[] = [];
  const ids = new Set<string>();
  for (const item of raw) {
    const candidate = validCandidate(item);
    if (!candidate?.url || ids.has(candidate.id)) return null;
    const url = approvedUrl(candidate.url, provider.origins);
    if (!url) return null;
    if (query.kind === "url" ? url !== query.url : !matchesName(candidate, query.text)) return null;
    ids.add(candidate.id);
    // Pick only metadata fields: provider-supplied "verified" or permission
    // attributes and raw measurements can never promote discovery results.
    candidates.push({ ...candidate, url, origin: "external", sourceId: provider.source.id, dataKind: "external_unverified", comparisonEligible: false });
  }
  return candidates;
}

export async function lookupWithPilot(
  raw: string,
  internalLookup: (query: LookupQuery) => readonly LocalLookupCandidate[],
  providers: readonly PilotProvider[] = [],
): Promise<PilotResult> {
  const query = parsePilotQuery(raw);
  if (!query) return { status: "invalid_query", candidates: [] };
  try {
    const internal = internalLookup(query);
    if (internal.length > 0) return {
      status: "confirmation_required",
      candidates: internal.map((candidate) => ({ ...candidate, origin: "internal", comparisonEligible: false })),
    };
  } catch {
    return { status: "source_failed", candidates: [] };
  }

  const eligible = providers.filter((provider) => query.kind === "name"
    ? provider.supportsNameSearch
    : approvedUrl(query.url, provider.origins) !== null);
  if (eligible.length === 0) return { status: "not_found", candidates: [] };

  const approved = eligible.filter(({ source }) =>
    permitsSourceOperation(source, "lookup") && permitsSourceOperation(source, "display"));
  if (approved.length === 0) return { status: "permission_required", candidates: [] };
  const candidates: PilotCandidate[] = [];
  let failed = false;
  for (const provider of approved) {
    try {
      const result = externalCandidates(await provider.search(query), query, provider);
      if (result === null) failed = true;
      else candidates.push(...result);
    } catch {
      failed = true;
    }
  }
  if (candidates.length) return { status: "confirmation_required", candidates };
  if (failed) return { status: "source_failed", candidates: [] };
  if (approved.length !== eligible.length) return { status: "permission_required", candidates: [] };
  return { status: "not_found", candidates: [] };
}
