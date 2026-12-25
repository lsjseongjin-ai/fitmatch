// Server read adapter for fitmatch.recommendation_rows. Only trusted server
// code may retrieve the view; never accept view rows from an HTTP client.
import { normalizeMeasurementToCm } from "../measurements/input";
import { searchProducts, type SearchInputs } from "../product-search";
import { productMeasurementKeys, type MeasurementKey } from "../product-storage";
import { validPresentation, presentationFields, type CatalogPresentation } from "./catalog-presentation";
import { publicProductUrl } from "../catalog/public-product-url";

export type RecommendationRow = Readonly<{
  product_id: string; variant_id: string; size_id: string;
  model_name: string; brand_name: string; size_label: string;
  color: string | null; season: string | null;
  measurement_set_id: string; table_version: string; product_url: string;
  original_unit: string; protocol_version: string; measurement_key: string; method: string;
  raw_unit: string; raw_value: string | number; normalized_cm: string | number;
  audience?:string|null; pants_type?:string|null; image_available?:boolean;
  publication_state: string; measurement_status: string; source_status: string;
  store_permission: string; reuse_permission: string; display_permission: string; permission_confirmed: boolean; price_krw?: string | number | null; stock_status?: string | null;
}>;

export type PublishedPantsCandidate = Readonly<CatalogPresentation & {
  productId: string; variantId: string; sizeId: string;
  name: string; brand: string; sizeLabel: string; color: string | null; season: string | null;
  measurementSetId: string; tableVersion: string; productUrl: string;
  measurements: Record<MeasurementKey, number>; priceKrw?: number; stockStatus?: "unknown"|"in_stock";
}>;

const mapping = new Map<string, [MeasurementKey, string]>([
  ["waist_flat_width", ["waist", "flat_width"]],
  ["hip_flat_width", ["hip", "flat_width"]],
  ["thigh_flat_width", ["thigh", "flat_width"]],
  ["rise", ["rise", "linear_length"]],
  ["hem_flat_width", ["hem", "flat_width"]],
  ["pants_length", ["length", "linear_length"]],
]);
const nonblank = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const fields = ["product_id", "variant_id", "size_id", "model_name", "brand_name", "size_label",
  "measurement_set_id", "table_version", "product_url", "original_unit", "protocol_version"] as const;

function allowed(row: RecommendationRow): boolean {
  return row.publication_state === "published" && row.measurement_status === "verified" &&
    row.source_status === "verified" && row.store_permission === "allowed" &&
    row.reuse_permission === "allowed" && row.display_permission === "allowed" &&
    row.permission_confirmed === true && row.protocol_version === "garment-v1" &&
    (row.original_unit === "cm" || row.original_unit === "inch") && fields.every((field) => nonblank(row[field]));
}

function positive(value: string | number): number | undefined {
  if (typeof value === "string" && !/^\d+(?:\.\d+)?$/.test(value)) return;
  if (typeof value !== "string" && typeof value !== "number") return;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 && parsed <= 300 ? parsed : undefined;
}

function readSize(rows: readonly RecommendationRow[]): PublishedPantsCandidate | null {
  const first = rows[0];
  if (!first || !allowed(first)) return null;
  if(publicProductUrl(first.product_url)!==first.product_url)return null;
  const presentation={audience:first.audience??undefined,pantsType:first.pants_type??undefined,imageAvailable:first.image_available===true?true:undefined};
  if(!validPresentation(presentation)||first.image_available!==undefined&&typeof first.image_available!=="boolean")return null;
  const rawPrice=first.price_krw;
  const stock=first.stock_status;
  if(rawPrice!=null && ((typeof rawPrice!=="number"&&typeof rawPrice!=="string")||typeof rawPrice==="string"&&!/^\d+$/.test(rawPrice)||!Number.isSafeInteger(Number(rawPrice))||Number(rawPrice)<0))return null;
  if(stock!=null&&stock!=="unknown"&&stock!=="in_stock")return null;
  if((rawPrice==null)!==(stock==null))return null;
  const measurements: Partial<Record<MeasurementKey, number>> = {};
  const seen = new Set<string>();
  for (const row of rows) {
    if (!allowed(row) || fields.some((field) => row[field] !== first[field]) ||
        row.price_krw !== rawPrice || row.stock_status !== stock || row.audience!==first.audience||row.pants_type!==first.pants_type||row.image_available!==first.image_available||row.color !== first.color || row.season !== first.season ||
        row.raw_unit !== first.original_unit || seen.has(row.measurement_key)) return null;
    seen.add(row.measurement_key);
    const key = mapping.get(row.measurement_key);
    if (!key) continue; // Circumference and inseam are not substitute measurements.
    if (row.method !== key[1]) return null;
    const raw = positive(row.raw_value), normalized = positive(row.normalized_cm);
    if (raw === undefined || normalized === undefined) return null;
    const cm = normalizeMeasurementToCm(raw, row.raw_unit as "cm" | "inch");
    if (Math.abs(normalized - cm) > 1e-9 || cm > 300) return null;
    measurements[key[0]] = cm;
  }
  // Existing scorer assumes all six candidate measurements. Missing values
  // are not zeros and must not produce a score until partial support exists.
  if (!productMeasurementKeys.every((key) => measurements[key] !== undefined)) return null;
  return {
    ...presentationFields(presentation as CatalogPresentation),
    productId: first.product_id, variantId: first.variant_id, sizeId: first.size_id,
    name: first.model_name, brand: first.brand_name, sizeLabel: first.size_label,
    color: first.color, season: first.season, measurementSetId: first.measurement_set_id,
    tableVersion: first.table_version, productUrl: first.product_url,
    measurements: measurements as Record<MeasurementKey, number>,
    ...(rawPrice!=null&&stock!=null?{priceKrw:Number(rawPrice),stockStatus:stock}:{}),
  };
}

export function buildPublishedPantsCandidates(rows: readonly RecommendationRow[]): PublishedPantsCandidate[] {
  const groups = new Map<string, RecommendationRow[]>();
  for (const row of rows) {
    if (!nonblank(row.size_id)) continue;
    const group = groups.get(row.size_id);
    if (group) group.push(row); else groups.set(row.size_id, [row]);
  }
  return [...groups.values()].map(readSize).filter((row): row is PublishedPantsCandidate => row !== null)
    .sort((a, b) => a.sizeId < b.sizeId ? -1 : a.sizeId > b.sizeId ? 1 : 0);
}

// Both entry paths receive the same candidate snapshot and use the unchanged
// six-measurement scoring algorithm. Variant is the grouping boundary.
export function searchPublishedPants(rows: readonly RecommendationRow[], inputs: SearchInputs, excludedVariantId?: string) {
  const ranked = searchProducts(inputs, buildPublishedPantsCandidates(rows).filter((row) => row.variantId !== excludedVariantId));
  if (ranked.status !== "success") return ranked;
  const seen = new Set<string>();
  return { ...ranked, results: ranked.results.filter(({ product }) => {
    if (seen.has(product.variantId)) return false;
    seen.add(product.variantId); return true;
  }) };
}

export function checkPublishedSize(rows: readonly RecommendationRow[], variantId: string, inputs: SearchInputs) {
  const candidates = buildPublishedPantsCandidates(rows).filter((row) => row.variantId === variantId);
  if (!candidates.length) return { status: "error", reason: "unknown_product" } as const;
  return searchProducts(inputs, candidates);
}
