// Browser-safe API adapter. Sends only normalized garment measurements and selected
// public variant identifiers; does not send wardrobe identity, body data or cookies.
import { validPresentation, presentationFields, type CatalogPresentation } from "./catalog-presentation";
import { shopLink } from "../fit-intake/shop-link";
import { lookupProductUrl, matchesProductUrl, publicProductUrl } from "../catalog/public-product-url";
export { publicProductUrl } from "../catalog/public-product-url";
import { normalizeLabel } from "../catalog/labels";
import { productMeasurementKeys, type MeasurementKey } from "../product-storage";
import type { SearchInputs } from "../product-search";

type Cm = Partial<Record<MeasurementKey, number>>;
export type ServerVariant = CatalogPresentation & {
  productId: string; variantId: string; name: string; brand: string;
  color: string | null; season: string | null; productUrls: string[];
  sizes: { sizeId: string; sizeLabel: string }[];
};
export type ServerCandidate = CatalogPresentation & {
  productId: string; variantId: string; sizeId: string; name: string; brand: string;
  color: string | null; season: string | null; productUrl: string; sizeLabel: string;
  measurements: Record<MeasurementKey, number>; priceKrw?:number; stockStatus?:"unknown"|"in_stock";
};
export type ServerMatch = { product: ServerCandidate; score: number; differences: Cm };
export const serverErrors = {
  invalid_request: "상품 식별자 또는 요청을 확인해 주세요.",
  invalid_measurement: "0보다 크고 300cm 이하인 올바른 의류 실측을 입력해 주세요.",
  insufficient_measurements: "실측을 최소 3개 입력해 주세요.",
  unknown_product: "현재 비교 가능한 게시 상품이 없습니다. 상품을 다시 선택해 주세요.",
  catalog_unavailable: "서버 카탈로그에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.",
} as const;
type ErrorReason = keyof typeof serverErrors;
type Failure = { status: "error"; reason: ErrorReason };
export type CatalogResponse = { status: "success"; variants: ServerVariant[] } | Failure;
export type MatchResponse = { status: "success"; results: ServerMatch[] } | Failure;
export const isServerVariantId = (id: unknown): id is string =>
  typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const number = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const bounded = (value: unknown): value is number => number(value) && value > 0 && value <= 300;
const unavailable = (): Failure => ({ status: "error", reason: "catalog_unavailable" });

export function measurementsForServer(inputs: SearchInputs): Cm | Failure {
  const cm: Cm = {};
  for (const key of productMeasurementKeys) {
    if (inputs[key] === undefined) continue;
    const value = inputs[key]?.valueCm;
    if (!bounded(value)) return { status: "error", reason: "invalid_measurement" };
    cm[key] = value;
  }
  return Object.keys(cm).length >= 3 ? cm : { status: "error", reason: "insufficient_measurements" };
}

function common(value: Record<string, unknown>) {
  return validPresentation(value)&&isServerVariantId(value.productId) && isServerVariantId(value.variantId) && text(value.name) && text(value.brand) &&
    (value.color === null || typeof value.color === "string") && (value.season === null || typeof value.season === "string");
}

function validVariant(value: unknown): value is ServerVariant {
  return record(value) && common(value) && Array.isArray(value.productUrls) && value.productUrls.length > 0 &&
    value.productUrls.every(url => typeof url === "string" && publicProductUrl(url) === url) && Array.isArray(value.sizes) && value.sizes.length > 0 &&
    value.sizes.every(size => record(size) && isServerVariantId(size.sizeId) && text(size.sizeLabel));
}
function validMatch(value: unknown, inputs: Cm, variant?: string): value is ServerMatch {
  if (!record(value) || !record(value.product) || !common(value.product) || !isServerVariantId(value.product.sizeId) ||
      !text(value.product.sizeLabel) || !text(value.product.productUrl) || publicProductUrl(value.product.productUrl) !== value.product.productUrl ||
      (variant && value.product.variantId !== variant) || !record(value.product.measurements) || !record(value.differences) ||
      !number(value.score) || !Number.isInteger(value.score) || value.score < 0 || value.score > 100) return false;
  if(value.product.priceKrw!==undefined ? (!Number.isSafeInteger(value.product.priceKrw)||Number(value.product.priceKrw)<0||!["unknown","in_stock"].includes(String(value.product.stockStatus))) : value.product.stockStatus!==undefined)return false;
  const measurements = value.product.measurements, differences = value.differences;
  if (!productMeasurementKeys.every(key => bounded(measurements[key]))) return false;
  if (!Object.keys(differences).every(key => productMeasurementKeys.includes(key as MeasurementKey))) return false;
  return productMeasurementKeys.every(key => inputs[key] === undefined ? differences[key] === undefined :
    number(differences[key]) && Math.abs((measurements[key] as number) - inputs[key]! - differences[key]) < 1e-8);
}
async function request(body: object, signal?: AbortSignal): Promise<unknown> {
  try {
    const response = await fetch("/api/recommendations", {
      method: "POST", credentials: "omit", cache: "no-store", redirect: "error",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000),
    });
    const data: unknown = await response.json();
    if (!record(data)) return unavailable();
    if (response.ok) return data.status === "success" ? data : unavailable();
    return data.status === "error" && typeof data.reason === "string" && Object.hasOwn(serverErrors,data.reason)
      ? { status: "error", reason: data.reason } : unavailable();
  } catch { return unavailable(); }
}
function failure(value: unknown): Failure {
  return record(value) && value.status === "error" && typeof value.reason === "string" && Object.hasOwn(serverErrors,value.reason)
    ? { status: "error", reason: value.reason as ErrorReason } : unavailable();
}
export async function fetchServerCatalog(variantId?: string, signal?: AbortSignal): Promise<CatalogResponse> {
  if (variantId !== undefined && !isServerVariantId(variantId)) return { status: "error", reason: "invalid_request" };
  const id = variantId?.toLowerCase();
  const value = await request({ mode:"catalog", ...(id ? { variantId:id } : {}) }, signal);
  if (record(value) && value.status === "success" && value.mode === "catalog" && Array.isArray(value.variants) &&
      value.variants.every(validVariant) && new Set(value.variants.map(item => item.variantId)).size === value.variants.length &&
      (!id || value.variants.every(item => item.variantId === id)))
    return { status:"success",variants:value.variants };
  return failure(value);
}
export async function fetchServerMatches(inputs: SearchInputs, variantId?: string, signal?: AbortSignal): Promise<MatchResponse> {
  const cm = measurementsForServer(inputs);
  if ("status" in cm) return cm;
  if (variantId !== undefined && !isServerVariantId(variantId)) return { status:"error",reason:"invalid_request" };
  const id = variantId?.toLowerCase(), mode = id ? "size_check" : "search";
  const value = await request({mode,measurementsCm:cm,...(id ? {variantId:id} : {})},signal);
  if (record(value) && value.status === "success" && value.mode === mode && Array.isArray(value.results) &&
      value.results.every(item => validMatch(item,cm,id)) &&
      new Set(value.results.map(item => id ? item.product.sizeId : item.product.variantId)).size === value.results.length)
    return {status:"success",results:value.results};
  return failure(value);
}

export function matchServerCatalog(variants: readonly ServerVariant[], raw: string): ServerVariant[] | null {
  const query = raw.trim();
  if (!query || query.length > 1000) return null;
  // An explicitly pasted URL is only an exact lookup in already approved
  // catalog records; never cause a browser or server fetch of that URL.
  if (/^[a-z][a-z\d+.-]*:|^\/\//i.test(query)) {
    const url = lookupProductUrl(query);
    if(!url)return null;
    // A variant with mixed product-number identities cannot safely expose
    // all of its sizes under a single pasted product URL.
    return variants.filter(item=>shopLink(url)
      ? item.productUrls.length>0&&item.productUrls.every(approved=>matchesProductUrl(approved,url))
      : item.productUrls.some(approved=>matchesProductUrl(approved,url)));
  }
  const words = normalizeLabel(query).split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  return variants.filter(item => {
    const haystack = normalizeLabel([item.brand,item.name,item.color,item.season].filter(Boolean).join(" "));
    return words.every(word => haystack.includes(word));
  });
}

// The customer selects a published option. Never send the original search
// text, a pasted URL, or placeholder measurements to look up its dimensions.
export async function fetchReferenceSize(
  variant: ServerVariant, sizeId: string, signal?: AbortSignal,
): Promise<{status:"success"; product:ServerCandidate} | Failure> {
  const options = variant.sizes.filter(option => option.sizeId === sizeId);
  if (!isServerVariantId(variant.variantId) || !isServerVariantId(sizeId) || options.length !== 1 ||
      variant.sizes.filter(option => normalizeLabel(option.sizeLabel) === normalizeLabel(options[0].sizeLabel)).length !== 1)
    return {status:"error",reason:"invalid_request"};
  const value = await request({mode:"reference",variantId:variant.variantId,sizeId}, signal);
  if (!record(value) || value.status !== "success" || value.mode !== "reference" || !record(value.product))
    return failure(value);
  const p = value.product;
  const measurements = p.measurements;
  if (!validPresentation(p)||p.audience!==variant.audience||p.pantsType!==variant.pantsType||p.imageAvailable!==variant.imageAvailable||p.productId !== variant.productId || p.variantId !== variant.variantId || p.sizeId !== sizeId ||
      p.name !== variant.name || p.brand !== variant.brand || p.color !== variant.color || p.season !== variant.season ||
      p.sizeLabel !== options[0].sizeLabel || !text(p.productUrl) || publicProductUrl(p.productUrl) !== p.productUrl ||
      !variant.productUrls.includes(p.productUrl) || !record(measurements) ||
      Object.keys(measurements).length !== productMeasurementKeys.length ||
      !productMeasurementKeys.every(key => bounded(measurements[key]))) return unavailable();
  return {status:"success",product:{
    ...presentationFields(variant),productId:variant.productId,variantId:variant.variantId,sizeId,name:variant.name,brand:variant.brand,
    color:variant.color,season:variant.season,sizeLabel:options[0].sizeLabel,productUrl:p.productUrl,
    measurements:measurements as ServerCandidate["measurements"],
  }};
}
