import { parseCsv } from "../seller-import/csv";
import { audiences, pantsTypes, type Audience, type PantsType } from "../pants/attributes";
import type { PantsOption } from "../pants/catalog";
import { publicProductUrl } from "../catalog/public-product-url";
import { normalizeLabel } from "../catalog/labels";

export const feedHeaders = ["seller_id", "product_id", "brand", "product_name", "audience", "pants_type", "size", "price_krw", "waist_cm", "hip_cm", "thigh_cm", "rise_cm", "hem_cm", "length_cm"] as const;
export const feedMaxBytes = 1024 * 1024;
export type SellerDataKind = "demo" | "seller_provided";
export type SellerModel = {
  id: number; modelKey: string; sellerId: string; productId: string; brand: string; name: string;
  audience: Audience; pantsType: PantsType; price: number; dataKind: SellerDataKind; productUrl?: string; options: PantsOption[];
};
type FeedResult = { ok: true; models: SellerModel[] } | { ok: false; errors: string[] };
const idPattern = /^[a-zA-Z0-9_-]{1,64}$/;
const decimal = /^\d+(?:\.\d+)?$/;
const keyFor = (seller: string, product: string) => `seller:${seller}:${product}`;

export function parseSellerFeed(text: string, dataKind: SellerDataKind, publicOnly=false): FeedResult {
  if (new TextEncoder().encode(text).length > feedMaxBytes) return { ok: false, errors: ["파일 크기는 1MB 이하여야 합니다."] };
  const parsed = parseCsv(text.replace(/^\uFEFF/, ""), 1001);
  if (!parsed.ok) return { ok: false, errors: [`${parsed.line}행: CSV 형식 또는 행 수 오류 (${parsed.code})`] };
  const [header, ...rows] = parsed.rows;
  const hasUrl = header?.fields.length === feedHeaders.length + 1 && header.fields[feedHeaders.length].trim() === "product_url";
  if (!header || (!hasUrl && header.fields.length !== feedHeaders.length) || !feedHeaders.every((name, i) => header.fields[i].trim() === name)) return { ok: false, errors: ["표준 헤더와 열 순서를 확인해 주세요."] };
  if (rows.length === 0) return { ok: false, errors: ["상품 사이즈 행이 없습니다."] };
  const groups = new Map<string, SellerModel>();
  const errors: string[] = [];
  const bad = (line: number, message: string) => errors.push(`${line}행: ${message}`);
  for (const row of rows) {
    if (row.fields.length !== feedHeaders.length + (hasUrl ? 1 : 0)) { bad(row.line, "열 수가 올바르지 않습니다."); continue; }
    const [sellerId, productId, brand, name, audience, pantsType, sizeLabel, priceText, ...rest] = row.fields.map((v) => v.trim());
    const measurements = rest.slice(0, 6);
    let productUrl: string | undefined;
    if (hasUrl && rest[6]) { try { if(publicOnly && publicProductUrl(rest[6])!==rest[6])throw new Error(); const url = new URL(rest[6]); if(url.protocol !== "https:" || url.username || url.password) throw new Error(); url.hash = ""; productUrl = url.href; } catch { bad(row.line, "상품 URL은 올바른 HTTPS 주소여야 합니다."); continue; } }
    if (!idPattern.test(sellerId) || !idPattern.test(productId) || !brand || brand.length > 120 || !name || name.length > 200 || !sizeLabel || sizeLabel.length > 50) { bad(row.line, "판매자·상품 ID 또는 필수 상품 정보가 올바르지 않습니다."); continue; }
    if (!Object.hasOwn(audiences, audience) || !Object.hasOwn(pantsTypes, pantsType)) { bad(row.line, "대상 또는 바지 종류가 표준 분류와 다릅니다."); continue; }
    const price = Number(priceText);
    if (!/^\d+$/.test(priceText) || !Number.isSafeInteger(price) || price < 0) { bad(row.line, "가격은 0 이상의 정수(원)여야 합니다."); continue; }
    if (!measurements.every((v) => decimal.test(v) && Number(v) > 0 && Number(v) <= 300)) { bad(row.line, "여섯 개의 양수 실측(cm)이 필요합니다. 각 값은 300cm 이하여야 합니다."); continue; }
    const modelKey = keyFor(sellerId, productId);
    let model = groups.get(modelKey);
    if (model && (model.brand !== brand || model.name !== name || model.audience !== audience || model.pantsType !== pantsType || model.productUrl !== productUrl)) { bad(row.line, "동일 판매자·상품 ID의 상품 정보가 다릅니다."); continue; }
    if (!model) {
      model = { id: -1000 - groups.size, modelKey, sellerId, productId, brand, name, audience: audience as Audience, pantsType: pantsType as PantsType, price, dataKind, productUrl, options: [] };
      groups.set(modelKey, model);
    }
    const normalizedSize = normalizeLabel(sizeLabel);
    if (model.options.some((option) => normalizeLabel(option.sizeLabel ?? "") === normalizedSize)) { bad(row.line, "같은 상품에 중복 사이즈가 있습니다."); continue; }
    const [waist, hip, thigh, rise, hem, length] = measurements.map(Number);
    model.options.push({ id: model.id, origin: "seller", sellerDataKind: dataKind, modelKey, optionKey: `${modelKey}:${encodeURIComponent(normalizedSize)}`, brand, name, audience: model.audience, pantsType: model.pantsType, price, sizeLabel, measurements: { waist, hip, thigh, rise, hem, length } });
  }
  return errors.length ? { ok: false, errors } : { ok: true, models: [...groups.values()] };
}
