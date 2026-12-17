import type { SearchResult } from "../product-search";
import type { Audience, PantsType } from "./attributes";
import type { PantsOption } from "./catalog";

export type PantsFilters = {
  audience: Audience | "all";
  pantsType: PantsType | "all";
  closeOnly: boolean;
};

export const initialFilters: PantsFilters = { audience: "all", pantsType: "all", closeOnly: false };
export const limitsCm = { waist: 1.5, length: 3 } as const;

export type PantsResult = SearchResult<PantsOption>;

export function meetsLimits({ differences }: PantsResult): boolean {
  return differences.waist !== undefined && differences.length !== undefined &&
    Math.abs(differences.waist) <= limitsCm.waist + 1e-8 &&
    Math.abs(differences.length) <= limitsCm.length + 1e-8;
}

// Input is the existing score-sorted snapshot. Apply the user's requirements
// before choosing a representative size. Keep first catalog option on ties.
export function matchPants(results: readonly PantsResult[], filters: PantsFilters) {
  const matches = new Map<string, PantsResult>();
  for (const result of results) {
    const { product } = result;
    if (filters.audience !== "all" && product.audience !== filters.audience && product.audience !== "unisex") continue;
    if (filters.pantsType !== "all" && product.pantsType !== filters.pantsType) continue;
    if (filters.closeOnly && !meetsLimits(result)) continue;
    if (!matches.has(product.modelKey)) matches.set(product.modelKey, result);
  }
  return [...matches.values()];
}
