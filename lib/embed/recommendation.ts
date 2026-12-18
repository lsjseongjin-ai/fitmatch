import { sampleModels, sellerModels } from "../pants/catalog";
import { searchProducts, type SearchInputs } from "../product-search";

// Demo adapter only. Later replace this lookup with a store-scoped product feed.
export function getEmbedProduct(productKey: string | null) {
  return [...sampleModels, ...sellerModels].find((model) => model.modelKey === productKey);
}

export function recommendEmbedSize(productKey: string | null, inputs: SearchInputs) {
  const model = getEmbedProduct(productKey);
  if (!model) return { status: "error", reason: "unknown_product" } as const;
  return searchProducts(inputs, model.options);
}
