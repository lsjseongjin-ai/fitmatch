import type {
  GarmentCategory,
  MeasurementDefinition,
  MeasurementKey,
  MeasurementMethod,
} from "./model";

export type CatalogCategory = GarmentCategory | "jacket";

const upperBodyMeasurements = new Map<MeasurementKey, MeasurementMethod>([
  ["body_length", "linear_length"],
  ["shoulder_width", "linear_length"],
  ["chest_flat_width", "flat_width"],
  ["chest_circumference", "circumference"],
  ["sleeve_length", "linear_length"],
]);

const pantsMeasurements = new Map<MeasurementKey, MeasurementMethod>([
  ["pants_length", "linear_length"],
  ["waist_flat_width", "flat_width"],
  ["waist_circumference", "circumference"],
  ["hip_flat_width", "flat_width"],
  ["hip_circumference", "circumference"],
  ["thigh_flat_width", "flat_width"],
  ["thigh_circumference", "circumference"],
  ["rise", "linear_length"],
  ["hem_flat_width", "flat_width"],
  ["hem_circumference", "circumference"],
  ["inseam", "linear_length"],
]);

const measurementsByCategory = new Map<CatalogCategory, ReadonlyMap<MeasurementKey, MeasurementMethod>>([
  ["short_sleeve_tshirt", upperBodyMeasurements],
  ["pants", pantsMeasurements],
  ["jacket", upperBodyMeasurements],
]);

export function measurementDefinitionFor(
  category: CatalogCategory,
  key: MeasurementKey,
): MeasurementDefinition | undefined {
  const method = measurementsByCategory.get(category)?.get(key);
  return method ? { key, method } : undefined;
}
