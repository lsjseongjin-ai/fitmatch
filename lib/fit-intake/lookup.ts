import { sampleModels, sellerModels } from "../pants/catalog";
import { publishedSellerModels } from "../pants/seller-catalog";
import { describePants } from "../pants/attributes";
import { normalizeLabel } from "../catalog/labels";
import { searchMyFitCatalog } from "../my-fit/catalog";
import type { TableSize } from "./table";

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
