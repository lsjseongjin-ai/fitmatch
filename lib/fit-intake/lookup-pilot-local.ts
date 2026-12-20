import { searchMyFitCatalog } from "../my-fit/catalog";
import { sellerModels, publishedSellerModels } from "../pants/seller-catalog";
import { normalizeLabel } from "../catalog/labels";
import { describePants } from "../pants/attributes";
import type { CatalogCategory } from "../measurements/definitions";
import { lookupWithPilot, type LocalLookupCandidate, type LookupQuery, type PilotProvider } from "./lookup-pilot";

const categories = new Map<string, CatalogCategory>([
  ["바지", "pants"], ["반소매 티셔츠", "short_sleeve_tshirt"], ["재킷", "jacket"],
]);

// Adapt the existing wardrobe and seller catalogs without changing search,
// scoring, storage or the existing single-product lookup API.
export function lookupPilotLocal(query: LookupQuery): LocalLookupCandidate[] {
  const raw = query.kind === "url" ? query.url : query.text;
  const wardrobe = searchMyFitCatalog(raw).flatMap((item): LocalLookupCandidate[] => {
    const category = categories.get(item.categoryLabel);
    return category ? [{
      id: item.variantId, brand: item.brand, name: item.modelName, category,
      url: item.url, variantLabel: item.variantLabel,
      sizeLabels: item.sizes.map(({ label }) => label), dataKind: "demo",
    }] : [];
  });
  const sellers = query.kind === "url"
    ? publishedSellerModels.filter((model) => model.productUrl === query.url)
    : sellerModels.filter((model) => {
      const haystack = normalizeLabel([model.brand, model.name, describePants(model)].join(" "));
      return normalizeLabel(query.text).split(/\s+/).every((term) => haystack.includes(term));
    });
  return [...wardrobe, ...sellers.map((model): LocalLookupCandidate => ({
    id: model.modelKey, brand: model.brand, name: model.name, category: "pants",
    sizeLabels: model.options.flatMap(({ sizeLabel }) => sizeLabel ? [sizeLabel] : []),
    dataKind: model.dataKind,
    ...("productUrl" in model && typeof model.productUrl === "string" ? { url: model.productUrl } : {}),
  }))];
}

// No actual provider is configured. The caller must pass approved adapters
// from a server-owned configuration, never from client data.
export function discoverPilotProduct(raw: string, providers: readonly PilotProvider[] = []) {
  return lookupWithPilot(raw, lookupPilotLocal, providers);
}
