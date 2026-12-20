import { productMeasurementKeys, type MeasurementKey, type Product } from "./product-storage";

export type SearchUnit = "cm" | "inch";
type SearchInput = Readonly<{
  raw: string;
  unit: SearchUnit;
  valueCm: number | null;
}>;
export type SearchInputs = Readonly<Partial<Record<MeasurementKey, SearchInput>>>;
type SearchMeasurements = Readonly<Partial<Record<MeasurementKey, number>>>;

export type FitCandidate = Pick<Product, "measurements">;

export type SearchResult<T extends FitCandidate = Product> = {
  product: T;
  score: number;
  differences: SearchMeasurements;
};

export type SearchSnapshot<T extends FitCandidate = Product> = {
  status: "success";
  inputs: SearchInputs;
  measurementsCm: SearchMeasurements;
  results: readonly SearchResult<T>[];
};

export type SearchAttempt<T extends FitCandidate = Product> =
  | SearchSnapshot<T>
  | { status: "error"; reason: "invalid_measurement" | "insufficient_measurements" };

const centimetersPerInch = 2.54;

export function createSearchInput(raw: string, unit: SearchUnit): SearchInput | undefined {
  if (raw === "") return undefined;

  const value = Number(raw);
  const valueCm = unit === "inch" ? value * centimetersPerInch : value;
  return { raw, unit, valueCm: Number.isFinite(valueCm) && valueCm > 0 ? valueCm : null };
}

function measurementInUnit(valueCm: number, unit: SearchUnit): number {
  return unit === "inch" ? valueCm / centimetersPerInch : valueCm;
}

export function formatMeasurementCm(valueCm: number, unit: SearchUnit): string {
  return measurementInUnit(valueCm, unit).toFixed(unit === "inch" ? 2 : 1);
}

export function formatSearchInput(input: SearchInput | undefined, unit: SearchUnit): string {
  if (input === undefined) return "";
  if (input.unit === unit || input.valueCm === null) return input.raw;

  const formatted = formatMeasurementCm(input.valueCm, unit);
  if (Number(formatted) !== 0) return formatted;

  // Keep small positive inputs visibly distinct from zero when the unit is changed.
  const converted = measurementInUnit(input.valueCm, unit);
  return converted > 0 ? String(converted) : formatted;
}

const weights: Record<MeasurementKey, number> = {
  waist: 0.25,
  hip: 0.2,
  thigh: 0.2,
  rise: 0.15,
  hem: 0.1,
  length: 0.1,
};

const tolerances: Record<MeasurementKey, number> = {
  waist: 2,
  hip: 3,
  thigh: 2,
  rise: 2,
  hem: 1.5,
  length: 3,
};

function calculateSimilarity<T extends FitCandidate>(input: SearchMeasurements, product: T): SearchResult<T> {
  let totalWeight = 0;
  let totalPenalty = 0;
  const differences: Partial<Record<MeasurementKey, number>> = {};

  for (const key of productMeasurementKeys) {
    const inputValue = input[key];
    if (inputValue === undefined) continue;

    const difference = product.measurements[key] - inputValue;
    differences[key] = difference;

    const weight = weights[key];
    const penalty = Math.min(Math.abs(difference) / tolerances[key], 2);
    totalWeight += weight;
    totalPenalty += penalty * weight;
  }

  const averagePenalty = totalWeight > 0 ? totalPenalty / totalWeight : 0;
  const score = Math.max(0, Math.round(100 - averagePenalty * 35));
  return { product, score, differences };
}

export function searchProducts<T extends FitCandidate>(
  inputs: SearchInputs,
  products: readonly T[]
): SearchAttempt<T> {
  const measurementsCm: Partial<Record<MeasurementKey, number>> = {};

  for (const key of productMeasurementKeys) {
    const valueCm = inputs[key]?.valueCm;
    if (valueCm === undefined) continue;
    if (valueCm === null || !Number.isFinite(valueCm) || valueCm <= 0) {
      return { status: "error", reason: "invalid_measurement" };
    }

    measurementsCm[key] = valueCm;
  }

  if (Object.keys(measurementsCm).length < 3) {
    return { status: "error", reason: "insufficient_measurements" };
  }

  const results = products.map((product) => calculateSimilarity(measurementsCm, product));
  results.sort((a, b) => b.score - a.score);
  return { status: "success", inputs: { ...inputs }, measurementsCm, results };
}

export function hasSearchInputChanges(snapshot: SearchSnapshot, inputs: SearchInputs): boolean {
  return productMeasurementKeys.some((key) => snapshot.measurementsCm[key] !== inputs[key]?.valueCm);
}

