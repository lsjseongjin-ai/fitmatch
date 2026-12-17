import type { Catalog, IdentityEvidence, ProductSelection, ProductSource, WardrobeItem } from "../catalog/model";
import { validateWardrobeItem } from "../catalog/validation";
import { sampleModels, sampleOptions } from "../pants/catalog";
import { describePants } from "../pants/attributes";
import type { CatalogCategory } from "../measurements/definitions";

export type MyFitCandidate = Readonly<{
  variantId: string;
  brand: string;
  modelName: string;
  categoryLabel: string;
  variantLabel: string;
  pantsLabel?: string;
  url: string;
  sizes: readonly Readonly<{ id: string; label: string }>[];
}>;

export type MyFitDraft = Readonly<{
  query: string;
  purchasedSizeLabel: string;
  selection?: Readonly<{
    variantId: string;
    sizeId: string;
    brand: string;
    modelName: string;
    variantLabel: string;
  }>;
}>;

type MyFitInput =
  | { query: string; purchasedSizeLabel: string }
  | { query: string; variantId: string; sizeId: string };

type DraftResult =
  | { ok: true; draft: MyFitDraft }
  | { ok: false; reason: "invalid_query" | "invalid_size" | "invalid_selection" };

const syntheticBrand = { id: "demo-loopwear", name: "루프웨어", verifiedAliases: [] };
const labBrand = { id: "demo-lab", name: "FITMATCH LAB", verifiedAliases: [] };
const pantsProducts = sampleModels.map((model) => ({
  id: model.modelKey === "demo-pants-navy" ? "demo-pants" : model.modelKey + "-product",
  brandId: model.brand === labBrand.name ? labBrand.id : syntheticBrand.id,
  modelName: model.name,
  category: "pants" as const,
}));

const syntheticSeller = { id: "demo-seller", name: "FITMATCH 합성 카탈로그" };
const syntheticVariants = [
  { id: "demo-tee-black", productId: "demo-tee", color: "블랙", season: "2026", slug: "daily-tee-black", labels: ["S", "M", "L"] },
  { id: "demo-tee-ivory", productId: "demo-tee", color: "아이보리", season: "2026", slug: "daily-tee-ivory", labels: ["S", "M", "L"] },
  ...sampleModels.map((model, index) => ({
    id: model.modelKey,
    productId: pantsProducts[index].id,
    color: model.modelKey === "demo-pants-navy" ? "네이비" : undefined,
    season: "2026",
    slug: model.modelKey === "demo-pants-navy" ? "daily-pants-navy" : model.modelKey,
    labels: model.options.map(({ sizeLabel }) => sizeLabel),
  })),
  { id: "demo-jacket-sand", productId: "demo-jacket", color: "샌드", season: "2026", slug: "light-jacket-sand", labels: ["M", "L", "XL"] },
] as const;

const categoryLabels: Readonly<Record<CatalogCategory, string>> = {
  short_sleeve_tshirt: "반소매 티셔츠",
  pants: "바지",
  jacket: "재킷",
};

const syntheticSources = syntheticVariants.map((variant): ProductSource => ({
  id: `${variant.id}-source`,
  sellerId: syntheticSeller.id,
  kind: "seller_provided",
  provider: syntheticSeller.name,
  method: "manual",
  url: `https://my-fit.example.invalid/products/${variant.slug}`,
  verificationStatus: "unverified",
  permissions: { lookup: "unknown", store: "unknown", reuse: "unknown", display: "unknown" },
}));

const syntheticCatalog: Catalog = {
  brands: [syntheticBrand, labBrand],
  products: [
    { id: "demo-tee", brandId: syntheticBrand.id, modelName: "데일리 티셔츠", category: "short_sleeve_tshirt" },
    ...pantsProducts,
    { id: "demo-jacket", brandId: syntheticBrand.id, modelName: "라이트 재킷", category: "jacket" },
  ],
  variants: syntheticVariants,
  sizes: syntheticVariants.flatMap((variant) => variant.labels.map((label) => ({
    id: `${variant.id}-${label.toLowerCase()}`,
    variantId: variant.id,
    label,
  }))),
  sellers: [syntheticSeller],
  sources: syntheticSources,
};

type CatalogCandidate = {
  candidate: MyFitCandidate;
  brandId: string;
  productId: string;
  sourceId: string;
};

const catalogCandidates = syntheticCatalog.variants.flatMap((variant): CatalogCandidate[] => {
  const product = syntheticCatalog.products.find(({ id }) => id === variant.productId);
  const brand = syntheticCatalog.brands.find(({ id }) => id === product?.brandId);
  const source = syntheticCatalog.sources.find(({ id }) => id === `${variant.id}-source`);
  if (!product || !brand || !source?.url) return [];

  const pants = sampleModels.find((model) => model.modelKey === variant.id);
  return [{
    brandId: brand.id,
    productId: product.id,
    sourceId: source.id,
    candidate: {
      variantId: variant.id,
      brand: brand.name,
      modelName: product.modelName,
      categoryLabel: categoryLabels[product.category],
      ...(pants ? { pantsLabel: describePants(pants) } : {}),
      variantLabel: [variant.color, variant.season].filter(Boolean).join(" · "),
      url: source.url,
      sizes: syntheticCatalog.sizes
        .filter(({ variantId }) => variantId === variant.id)
        .map(({ id, label }) => ({ id, label })),
    },
  }];
});

type ParsedQuery = { kind: "url"; url: string } | { kind: "name"; terms: string[] };

function normalizeText(text: string): string {
  return text.normalize("NFKC").toLowerCase();
}

function parseQuery(query: string): ParsedQuery | undefined {
  const trimmed = query.trim();
  if (!trimmed) return undefined;

  try {
    const url = new URL(trimmed);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return undefined;
    return { kind: "url", url: url.href };
  } catch {
    if (/^(?:https?:|[a-z][a-z\d+.-]*:\/\/|\/\/)/i.test(trimmed)) return undefined;
    const terms = normalizeText(trimmed).split(/[\s·,]+/).filter(Boolean);
    return terms.length > 0 ? { kind: "name", terms } : undefined;
  }
}

function findCandidates(query: ParsedQuery): CatalogCandidate[] {
  return catalogCandidates.filter(({ candidate }) => {
    if (query.kind === "url") return candidate.url === query.url;

    const searchable = normalizeText([candidate.brand, candidate.modelName, candidate.categoryLabel, candidate.variantLabel, candidate.pantsLabel].join(" "));
    return query.terms.every((term) => searchable.includes(term));
  });
}

export function isMyFitQueryValid(query: string): boolean {
  return parseQuery(query) !== undefined;
}

export function searchMyFitCatalog(query: string): readonly MyFitCandidate[] {
  const parsed = parseQuery(query);
  return parsed ? findCandidates(parsed).map(({ candidate }) => candidate) : [];
}

function userEvidence(resolvedId: string): IdentityEvidence {
  return { kind: "user_confirmation", resolvedId, reference: "MY FIT 사용자 선택" };
}

export function createMyFitDraft(input: MyFitInput): DraftResult {
  const parsed = parseQuery(input.query);
  if (!parsed) return { ok: false, reason: "invalid_query" };

  if ("purchasedSizeLabel" in input) {
    if (!input.purchasedSizeLabel.trim()) return { ok: false, reason: "invalid_size" };
    return { ok: true, draft: { query: input.query, purchasedSizeLabel: input.purchasedSizeLabel } };
  }

  if (!input.sizeId.trim()) return { ok: false, reason: "invalid_size" };
  const selected = findCandidates(parsed).find(({ candidate }) => candidate.variantId === input.variantId);
  const size = selected?.candidate.sizes.find(({ id }) => id === input.sizeId);
  if (!selected || !size) return { ok: false, reason: "invalid_selection" };

  const { candidate, brandId, productId, sourceId } = selected;
  const selection: ProductSelection = { brandId, productId, variantId: candidate.variantId, sizeId: size.id };
  const item: WardrobeItem = {
    id: "my-fit-draft",
    ownerId: "local-browser",
    input: parsed.kind === "url" ? parsed : { kind: "name", brand: candidate.brand, productName: candidate.modelName },
    purchasedSizeLabel: size.label,
    identityMatch: {
      sourceId,
      selection,
      status: "confirmed",
      confirmation: "user",
      evidence: {
        brand: userEvidence(brandId),
        model: userEvidence(productId),
        variant: userEvidence(candidate.variantId),
        size: userEvidence(size.id),
      },
    },
  };
  if (!validateWardrobeItem(syntheticCatalog, item).ok) return { ok: false, reason: "invalid_selection" };

  return {
    ok: true,
    draft: {
      query: input.query,
      purchasedSizeLabel: size.label,
      selection: {
        variantId: candidate.variantId,
        sizeId: size.id,
        brand: candidate.brand,
        modelName: candidate.modelName,
        variantLabel: candidate.variantLabel,
      },
    },
  };
}

// Only resolve a stored explicit selection to the same local fixture. A typed
// name/URL or a guessed size must never get measurements automatically.
export function wardrobeSample(entry: MyFitDraft) {
  const selection = entry.selection;
  if (!selection) return undefined;
  // Text searches can outlive changes to category labels. An explicit product
  // URL, however, must still refer to the selected variant.
  const query = parseQuery(entry.query);
  const stored = catalogCandidates.find(({ candidate }) => candidate.variantId === selection.variantId);
  if (!query || !stored || stored.candidate.variantLabel !== selection.variantLabel ||
    (query.kind === "url" && stored.candidate.url !== query.url)) return undefined;
  return sampleOptions.find((option) =>
    option.modelKey === selection.variantId && option.optionKey === selection.sizeId &&
    option.sizeLabel === entry.purchasedSizeLabel &&
    option.name === selection.modelName && option.brand === selection.brand
  );
}
