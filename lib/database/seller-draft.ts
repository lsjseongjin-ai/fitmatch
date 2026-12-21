import { parseSellerFeed } from "../seller-catalog/feed";
import { normalizeLabel } from "../catalog/labels";
import { parsePilotQuery } from "../fit-intake/lookup-pilot";
import { productMeasurementKeys, type MeasurementKey } from "../product-storage";

export type DraftSize = Readonly<{
  size_label: string;
  price_krw: number;
  measurements: Record<MeasurementKey, number>;
}>;
export type DraftProduct = Readonly<{
  product_id: string; brand: string; name: string;
  audience: string; pants_type: string; product_url: string | null;
  sizes: readonly DraftSize[];
}>;
export type SellerDraftPreview =
  | { ok: false; errors: readonly string[] }
  | { ok: true; feedKey: string; products: readonly DraftProduct[]; sizeCount: number; verification: "unverified" };

const idPattern = /^[A-Za-z0-9_-]{1,64}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hasControl = (value: string) => [...value].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

/** The feed key comes from the selected organization's server metadata.
 * This preview is not publication approval; the database rechecks scope.
 */
export function previewSellerDraft(csv: string, expectedFeedKey: string): SellerDraftPreview {
  if (!idPattern.test(expectedFeedKey)) return { ok: false, errors: ["승인된 판매자 피드 식별자가 필요합니다."] };
  const parsed = parseSellerFeed(csv, "seller_provided");
  if (!parsed.ok) return parsed;
  if (parsed.models.length > 200) return { ok: false, errors: ["한 번에 최대 200개 상품을 가져올 수 있습니다."] };
  if (parsed.models.some((model) => model.sellerId !== expectedFeedKey))
    return { ok: false, errors: ["현재 판매 조직과 다른 seller_id가 포함되어 있습니다."] };
  const products: DraftProduct[] = [];
  let sizeCount = 0;
  for (const model of parsed.models) {
    if ([model.brand, model.name].some(hasControl) || model.options.length > 100)
      return { ok: false, errors: ["상품 정보 또는 사이즈 개수(최대 100개)를 확인해 주세요."] };
    if (model.productUrl) {
      const url = parsePilotQuery(model.productUrl);
      if (url?.kind !== "url" || url.url !== model.productUrl || new URL(url.url).search ||
          model.productUrl.length > 1000 || /[?@#]/.test(model.productUrl))
        return { ok: false, errors: ["상품 URL에 인증 정보나 검색 매개변수가 포함되어 있거나 올바르지 않습니다."] };
    }
    if (model.options.some((option) => !option.sizeLabel || hasControl(option.sizeLabel)))
      return { ok: false, errors: ["사이즈 표기를 확인해 주세요."] };
    const sizes = model.options.map((option) => ({
      size_label: option.sizeLabel ?? "",
      price_krw: option.price,
      // Copy exact supported fields. Do not submit local IDs, origin, or verification flags.
      measurements: Object.fromEntries(productMeasurementKeys.map((key) => [key, option.measurements[key]])) as Record<MeasurementKey, number>,
    })).sort((a, b) => compare(normalizeLabel(a.size_label), normalizeLabel(b.size_label)));
    sizeCount += sizes.length;
    products.push({
      product_id: model.productId, brand: model.brand, name: model.name, audience: model.audience,
      pants_type: model.pantsType, product_url: model.productUrl ?? null, sizes,
    });
  }
  return { ok: true, feedKey: expectedFeedKey, products: products.sort((a, b) => compare(a.product_id, b.product_id)),
    sizeCount, verification: "unverified" };
}

/** Send only after an authorized user confirms the complete preview.
 * The server must derive the user from auth.uid and validate membership,
 * feed key, content and bounds again; this is only a payload builder.
 */
export function prepareSellerDraftSubmission(preview: SellerDraftPreview, organizationId: string, confirmed: boolean) {
  if (confirmed !== true) return { ok: false, reason: "confirmation_required" } as const;
  if (!preview.ok || !uuidPattern.test(organizationId)) return { ok: false, reason: "invalid_preview" } as const;
  return { ok: true, args: {
    p_organization_id: organizationId, p_feed_key: preview.feedKey, p_confirmed: true,
    p_products: preview.products.map(({ product_id, brand, name, audience, pants_type, product_url, sizes }) =>
      ({ product_id, brand, name, audience, pants_type, product_url, sizes: sizes.map(({ size_label, price_krw, measurements }) => ({
        size_label, price_krw, measurements: Object.fromEntries(productMeasurementKeys.map((key) => [key, measurements[key]]))
      })) })),
  } } as const;
}
