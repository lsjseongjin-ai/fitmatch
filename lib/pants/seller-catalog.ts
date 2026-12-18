import type { PantsOption } from "./catalog";
import { parseSellerFeed } from "../seller-catalog/feed";
import { publishedCsv, publishedKind } from "../seller-catalog/published";

// Synthetic merchant feed for testing the shared catalog. No real seller is implied.
const sellerId = "demo-store";
const productId = "001";
const modelKey = `seller-${sellerId}-${productId}`;
const model = {
  id: -1,
  sellerId,
  productId,
  modelKey,
  brand: "DEMO STORE",
  name: "와이드 데님 팬츠",
  audience: "unisex" as const,
  pantsType: "denim" as const,
  price: 59000,
};
const rows = [
  ["S", 35, 46, 29, 29, 21, 99],
  ["M", 38, 49, 31, 30, 22, 102],
  ["L", 41, 52, 33, 31, 23, 105],
] as const;

const demoModels = [{
  ...model,
  dataKind: "demo" as const,
  options: rows.map(([sizeLabel, waist, hip, thigh, rise, hem, length]): PantsOption => ({
    ...model,
    origin: "seller",
    sellerDataKind: "demo",
    optionKey: `${modelKey}-${sizeLabel}`,
    sizeLabel,
    measurements: { waist, hip, thigh, rise, hem, length },
  })),
}];

const parsed = publishedCsv ? parseSellerFeed(publishedCsv, publishedKind) : null;
if (parsed && !parsed.ok) throw new Error("Invalid published seller catalog: " + parsed.errors.join("; "));
export const publishedSellerModels = parsed?.ok ? parsed.models : [];
export const sellerModels = [...demoModels, ...publishedSellerModels];
export const sellerOptions = sellerModels.flatMap((item) => item.options);
