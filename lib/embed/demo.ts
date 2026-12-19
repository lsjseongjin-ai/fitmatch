import { sampleOptions } from "../pants/catalog";
import { createSearchInput, type SearchInputs } from "../product-search";
import { productMeasurementKeys, type MeasurementKey } from "../product-storage";

// The demo uses the same synthetic wardrobe item on the homepage and in the widget.
export const demoReference = sampleOptions.find((option) => option.optionKey === "demo-pants-navy-28")!;
export const demoProductKey = "sample-pants-7";
export const demoValues = Object.fromEntries(productMeasurementKeys.map((key) => [
  key, String(demoReference.measurements[key]),
])) as Record<MeasurementKey, string>;
export const demoInputs: SearchInputs = Object.fromEntries(productMeasurementKeys.map((key) => [
  key, createSearchInput(demoValues[key], "cm"),
]));
