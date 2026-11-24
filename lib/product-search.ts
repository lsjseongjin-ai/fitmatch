import { productMeasurementKeys, type MeasurementKey, type Product } from "./product-storage";

export type SearchUnit = "cm" | "inch";
type SearchInputs = Readonly<Record<MeasurementKey, string>>;
type SearchMeasurements = Readonly<Partial<Record<MeasurementKey, number>>>;

type SearchResult = {
  product: Product;
  score: number;
  differences: SearchMeasurements;
};

export type SearchSnapshot = {
  status: "success";
  inputs: SearchInputs;
  unit: SearchUnit;
  measurementsCm: SearchMeasurements;
  results: readonly SearchResult[];
};

export type SearchAttempt =
  | SearchSnapshot
  | { status: "error"; reason: "invalid_measurement" | "insufficient_measurements" };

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

function calculateSimilarity(input: SearchMeasurements, product: Product): SearchResult {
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

export function searchProducts(
  inputs: SearchInputs,
  unit: SearchUnit,
  products: readonly Product[]
): SearchAttempt {
  const measurementsCm: Partial<Record<MeasurementKey, number>> = {};

  for (const key of productMeasurementKeys) {
    const value = inputs[key];
    if (value === "") continue;

    const measurement = Number(value);
    const measurementCm = unit === "inch" ? measurement * 2.54 : measurement;
    if (!Number.isFinite(measurement) || measurement <= 0 || !Number.isFinite(measurementCm)) {
      return { status: "error", reason: "invalid_measurement" };
    }

    measurementsCm[key] = measurementCm;
  }

  if (Object.keys(measurementsCm).length < 3) {
    return { status: "error", reason: "insufficient_measurements" };
  }

  const results = products.map((product) => calculateSimilarity(measurementsCm, product));
  results.sort((a, b) => b.score - a.score);
  return { status: "success", inputs: { ...inputs }, unit, measurementsCm, results };
}

export function hasSearchInputChanges(
  snapshot: SearchSnapshot,
  inputs: SearchInputs,
  unit: SearchUnit
): boolean {
  return snapshot.unit !== unit || productMeasurementKeys.some((key) => snapshot.inputs[key] !== inputs[key]);
}
