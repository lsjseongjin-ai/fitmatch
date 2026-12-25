import { presentationFields, type CatalogPresentation } from "./catalog-presentation";
import { createSearchInput, type SearchInputs } from "../product-search";
import { productMeasurementKeys, type MeasurementKey } from "../product-storage";
import {
  buildPublishedPantsCandidates, searchPublishedPants, checkPublishedSize,
  type RecommendationRow, type PublishedPantsCandidate,
} from "./recommendation-read";

export const recommendationRowLimit = 6000;
export const recommendationBodyLimit = 4096;
export const recommendationSql = "select * from fitmatch.read_recommendation_rows($1::uuid)";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (value: unknown): value is string => typeof value === "string" && uuid.test(value);
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const knownKeys = (value: Record<string, unknown>, allowed: readonly string[]) =>
  Object.keys(value).every(key => allowed.includes(key));

type RecommendationRequest =
  | { mode: "reference"; variantId: string; sizeId: string }
  | { mode: "catalog"; variantId?: string }
  | { mode: "search"; inputs: SearchInputs; excludedVariantId?: string }
  | { mode: "size_check"; inputs: SearchInputs; variantId: string };
type InputError = "invalid_request" | "invalid_measurement" | "insufficient_measurements";

export function parseRecommendationRequest(value: unknown): RecommendationRequest | InputError {
  if (!record(value)) return "invalid_request";
  if (value.mode === "reference") {
    if (!knownKeys(value, ["mode","variantId","sizeId"]) || !isUuid(value.variantId) || !isUuid(value.sizeId))
      return "invalid_request";
    return { mode:"reference", variantId:value.variantId.toLowerCase(), sizeId:value.sizeId.toLowerCase() };
  }
  if (value.mode === "catalog") {
    if (!knownKeys(value, ["mode", "variantId"]) || (value.variantId !== undefined && !isUuid(value.variantId))) return "invalid_request";
    return { mode: "catalog", ...(isUuid(value.variantId) ? { variantId: value.variantId.toLowerCase() } : {}) };
  }
  if (value.mode !== "search" && value.mode !== "size_check") return "invalid_request";
  const mode = value.mode;
  if (!knownKeys(value, ["mode", "measurementsCm", mode === "search" ? "excludedVariantId" : "variantId"]))
    return "invalid_request";
  if (mode === "size_check" && !isUuid(value.variantId)) return "invalid_request";
  if (mode === "search" && value.excludedVariantId !== undefined && !isUuid(value.excludedVariantId))
    return "invalid_request";
  if (!record(value.measurementsCm) || !knownKeys(value.measurementsCm, productMeasurementKeys))
    return "invalid_measurement";
  const inputs: Partial<Record<MeasurementKey, ReturnType<typeof createSearchInput>>> = {};
  for (const key of productMeasurementKeys) {
    if (!Object.hasOwn(value.measurementsCm, key)) continue;
    const measurement = value.measurementsCm[key];
    if (typeof measurement !== "number" || !Number.isFinite(measurement) || measurement <= 0 || measurement > 300)
      return "invalid_measurement";
    inputs[key] = createSearchInput(String(measurement), "cm");
  }
  if (Object.keys(inputs).length < 3) return "insufficient_measurements";
  if (mode === "size_check") return { mode, inputs, variantId: (value.variantId as string).toLowerCase() };
  return { mode, inputs, ...(isUuid(value.excludedVariantId) ? { excludedVariantId: value.excludedVariantId.toLowerCase() } : {}) };
}

export type RecommendationReader = (variantId: string | null) => Promise<unknown>;
const textFields = [
  "product_id","variant_id","size_id","model_name","brand_name","size_label",
  "measurement_set_id","table_version","product_url","original_unit","protocol_version",
  "measurement_key","method","raw_unit","publication_state","measurement_status","source_status",
  "store_permission","reuse_permission","display_permission",
] as const;

function validRow(row: unknown): row is RecommendationRow {
  if (!record(row)) return false;
  return textFields.every(key => typeof row[key] === "string") &&
    ["product_id","variant_id","size_id","measurement_set_id"].every(key => isUuid(row[key])) &&
    (row.color === null || typeof row.color === "string") &&
    (row.season === null || typeof row.season === "string") &&
    typeof row.permission_confirmed === "boolean" &&
    ["raw_value","normalized_cm"].every(key => typeof row[key] === "string" || typeof row[key] === "number");
}

// Public response omits internal verification/source records and credential data.
function publicCandidate(candidate: PublishedPantsCandidate) {
  const { productId, variantId, sizeId, name, brand, sizeLabel, color, season, productUrl, measurements } = candidate;
  return { ...presentationFields(candidate),productId, variantId, sizeId, name, brand, sizeLabel, color, season, productUrl, measurements, ...(candidate.priceKrw!==undefined?{priceKrw:candidate.priceKrw,stockStatus:candidate.stockStatus}:{}) };
}

export async function runRecommendation(value: unknown, read: RecommendationReader) {
  const parsed = parseRecommendationRequest(value);
  if (typeof parsed === "string") return { status: "error", reason: parsed } as const;
  try {
    const variantId = parsed.mode === "search" ? null : parsed.variantId ?? null;
    const rows = await read(variantId);
    if (!Array.isArray(rows) || rows.length > recommendationRowLimit || !rows.every(validRow))
      return { status: "error", reason: "catalog_unavailable" } as const;
    // Any inconsistent/partial size invalidates this bounded snapshot; never
    // silently substitute demo products or score a truncated catalog.
    if (variantId !== null && rows.some(row => row.variant_id !== variantId))
      return { status: "error", reason: "catalog_unavailable" } as const;
    const candidates = buildPublishedPantsCandidates(rows);
    if (candidates.length !== new Set(rows.map(row => row.size_id)).size)
      return { status: "error", reason: "catalog_unavailable" } as const;
    const presentations=new Map<string,string>();
    for(const candidate of candidates){
      const meta=JSON.stringify(presentationFields(candidate));
      if(presentations.has(candidate.variantId)&&presentations.get(candidate.variantId)!==meta)return {status:"error",reason:"catalog_unavailable"} as const;
      presentations.set(candidate.variantId,meta);
    }
    if (parsed.mode === "reference") {
      const candidate = candidates.find(item => item.variantId === parsed.variantId && item.sizeId === parsed.sizeId);
      if (!candidate) return { status:"error", reason:"unknown_product" } as const;
      return { status:"success", mode:"reference", product:publicCandidate(candidate) } as const;
    }
    if (parsed.mode === "catalog") {
      const variants = new Map<string, CatalogPresentation & { productId: string; variantId: string; name: string; brand: string;
        color: string | null; season: string | null; productUrls: string[]; sizes: { sizeId: string; sizeLabel: string }[] }>();
      for (const candidate of candidates) {
        const existing = variants.get(candidate.variantId);
        const size = { sizeId: candidate.sizeId, sizeLabel: candidate.sizeLabel };
        if (existing) {
          if(existing.audience!==candidate.audience||existing.pantsType!==candidate.pantsType||existing.imageAvailable!==candidate.imageAvailable)return {status:"error",reason:"catalog_unavailable"} as const;
          existing.sizes.push(size);
          if (!existing.productUrls.includes(candidate.productUrl)) existing.productUrls.push(candidate.productUrl);
        }
        else {
          const { productId, variantId, name, brand, color, season } = candidate;
          variants.set(variantId, { ...presentationFields(candidate),productId, variantId, name, brand, color, season, productUrls: [candidate.productUrl], sizes: [size] });
        }
      }
      return { status: "success", mode: "catalog", variants: [...variants.values()] } as const;
    }
    const result = parsed.mode === "search"
      ? searchPublishedPants(rows, parsed.inputs, parsed.excludedVariantId)
      : checkPublishedSize(rows, parsed.variantId, parsed.inputs);
    if (result.status === "error") return result;
    return { status: "success", mode: parsed.mode, results: result.results.map(({ product, score, differences }) =>
      ({ product: publicCandidate(product), score, differences })) } as const;
  } catch {
    return { status: "error", reason: "catalog_unavailable" } as const;
  }
}

export async function handleRecommendationRequest(request: Request, read: RecommendationReader): Promise<Response> {
  const json = (body: unknown, status: number) => Response.json(body, {
    status, headers: { "Cache-Control": "no-store" },
  });
  const bad = (status: number, reason: string) => json({ status: "error", reason }, status);
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
    return bad(415, "invalid_request");
  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > recommendationBodyLimit) return bad(413, "request_too_large");
  let value: unknown;
  try {
    const reader = request.body?.getReader();
    if (!reader) return bad(400, "invalid_request");
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let body = "", bytes = 0;
    try {
      while (true) {
        const { done, value: chunk } = await reader.read();
        if (done) break;
        bytes += chunk.byteLength;
        if (bytes > recommendationBodyLimit) {
          await reader.cancel();
          return bad(413, "request_too_large");
        }
        body += decoder.decode(chunk, { stream: true });
      }
      value = JSON.parse(body + decoder.decode());
    } finally {
      reader.releaseLock();
    }
  } catch {
    return bad(400, "invalid_request");
  }
  const response = await runRecommendation(value, read);
  if (response.status === "success") return json(response, 200);
  return json(response, response.reason === "catalog_unavailable" ? 503 : response.reason === "unknown_product" ? 404 : 400);
}
