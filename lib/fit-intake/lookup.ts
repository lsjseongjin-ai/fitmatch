import { sampleModels, sellerModels } from "../pants/catalog";
import { publishedSellerModels } from "../pants/seller-catalog";
import { describePants } from "../pants/attributes";
import { normalizeLabel } from "../catalog/labels";
import { searchMyFitCatalog } from "../my-fit/catalog";
import type { TableSize } from "./table";
import { parsePilotQuery } from "./lookup-pilot";

export function normalizeProductUrl(raw: string): string | null {
  try { const url = new URL(raw.trim()); if(url.protocol !== "https:" || url.username || url.password)return null; url.hash=""; return url.href; } catch { return null; }
}
export type ProductLookup = { modelKey:string; name:string; brand:string; sizes:TableSize[]; kind:"demo"|"seller_provided" };
export function lookupProductUrl(raw: string): ProductLookup | null {
  const url = normalizeProductUrl(raw); if (!url) return null;
  const sellers = publishedSellerModels.filter((model)=>model.productUrl === url);
  if (sellers.length === 1) {const model=sellers[0];return {modelKey:model.modelKey,name:model.name,brand:model.brand,kind:model.dataKind,sizes:model.options.map((option)=>({sizeLabel:option.sizeLabel!,measurementsCm:option.measurements}))};}
  if (sellers.length > 1) return null;
  const candidate = searchMyFitCatalog(url);
  if(candidate.length !== 1)return null;
  const model=sampleModels.find((item)=>item.modelKey===candidate[0].variantId);
  return model ? {modelKey:model.modelKey,name:model.name,brand:model.brand,kind:"demo",sizes:model.options.map((option)=>({sizeLabel:option.sizeLabel,measurementsCm:option.measurements}))} : null;
}

// The same catalog and size records used by the standalone fit engine and embedded widget.
export function searchCatalogProducts(query: string): ProductLookup[] {
  const terms=normalizeLabel(query).split(/\s+/).filter(Boolean);if(!terms.length)return [];
  return [...sampleModels,...sellerModels].filter((model)=>{const hay=normalizeLabel([model.brand,model.name,describePants(model)].join(" "));return terms.every((term)=>hay.includes(term));}).slice(0,30).map((model)=>({modelKey:model.modelKey,name:model.name,brand:model.brand,kind:"dataKind" in model?model.dataKind:"demo",sizes:model.options.map((option)=>({sizeLabel:option.sizeLabel!,measurementsCm:option.measurements}))}));
}



// Only internal products with actual catalog measurements can be returned.
// This is deliberately separate from external discovery/review candidates.
export type CatalogSearchResult =
  | { status: "invalid_query" | "not_found" | "identity_conflict"; products: [] }
  | { status: "found"; products: ProductLookup[] };

export function findCatalogProducts(raw: string, mode: "auto" | "url" | "name" = "auto"): CatalogSearchResult {
  const query = parsePilotQuery(raw);
  if (!query || (mode !== "auto" && query.kind !== mode)) return {status:"invalid_query",products:[]};
  if (query.kind === "name") {
    return catalogSearchResult(searchCatalogProducts(query.text));
  }

  // A URL conflict must not silently pick one seller or a demo product.
  const sellers: ProductLookup[] = publishedSellerModels
    .filter((model) => model.productUrl === query.url)
    .map((model) => ({modelKey:model.modelKey,name:model.name,brand:model.brand,kind:model.dataKind,
      sizes:model.options.map((option)=>({sizeLabel:option.sizeLabel!,measurementsCm:option.measurements}))}));
  const demos: ProductLookup[] = searchMyFitCatalog(query.url).flatMap((candidate) => {
    const model = sampleModels.find((item) => item.modelKey === candidate.variantId);
    return model ? [{modelKey:model.modelKey,name:model.name,brand:model.brand,kind:"demo",
      sizes:model.options.map((option)=>({sizeLabel:option.sizeLabel,measurementsCm:option.measurements}))}] : [];
  });
  return catalogSearchResult([...sellers, ...demos]);
}

function catalogSearchResult(products: ProductLookup[]): CatalogSearchResult {
  // Repeated keys anywhere in the shared catalog would make the existing
  // widget ambiguous, even if only one of those records matched a query.
  const catalog = [...sampleModels, ...sellerModels];
  if (products.some((item) => catalog.filter((model) => model.modelKey === item.modelKey).length !== 1)) {
    return {status:"identity_conflict",products:[]};
  }
  return products.length ? {status:"found",products} : {status:"not_found",products:[]};
}
