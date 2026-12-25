import { parseReferences } from "../fit-intake/references";
import { wardrobeSample } from "../my-fit/catalog";
import type { MyFitEntry } from "../my-fit/storage";
import { createSearchInput, type SearchInputs } from "../product-search";
import { productMeasurementKeys } from "../product-storage";

// Only a stored explicit catalog selection can be used as a reference here.
export function wardrobeReferences(entries: readonly MyFitEntry[]) {
  return entries.flatMap((entry) => {
    const option = wardrobeSample(entry);
    if (!option) return [];
    const inputs: SearchInputs = Object.fromEntries(productMeasurementKeys.map((key) => [
      key, createSearchInput(String(option.measurements[key]), "cm"),
    ]));
    return [{ id: "sample:" + entry.id, kind: "demo" as const, label: `${option.brand} · ${option.name} ${option.sizeLabel}`, inputs }];
  });
}

export function confirmedReferences(raw: string | null) {
  const references = parseReferences(raw);
  if (!references) return null;
  return references.map((entry, index) => {
    const inputs: SearchInputs = Object.fromEntries(productMeasurementKeys.flatMap((key) => {
      const value = entry.measurementsCm[key];
      return value === undefined ? [] : [[key, createSearchInput(String(value), "cm")]];
    }));
    return { id: `confirmed:${index}:${entry.id}`, kind: "confirmed" as const, variantId:entry.variantId, label: `${entry.name} · ${entry.sizeLabel}`, inputs };
  });
}

export type FitChoice = ReturnType<typeof wardrobeReferences>[number] | NonNullable<ReturnType<typeof confirmedReferences>>[number];
