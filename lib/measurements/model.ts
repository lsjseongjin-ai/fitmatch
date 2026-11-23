export type MeasurementUnit = "cm" | "inch";

export type GarmentCategory = "short_sleeve_tshirt" | "pants";

export type MeasurementMethod = "flat_width" | "circumference" | "linear_length";

export type MeasurementKey =
  | "body_length"
  | "pants_length"
  | "shoulder_width"
  | "chest_flat_width"
  | "chest_circumference"
  | "sleeve_length"
  | "waist_flat_width"
  | "waist_circumference"
  | "hip_flat_width"
  | "hip_circumference"
  | "thigh_flat_width"
  | "thigh_circumference"
  | "rise"
  | "hem_flat_width"
  | "hem_circumference"
  | "inseam";

export type MeasurementDefinition = {
  key: MeasurementKey;
  method: MeasurementMethod;
};

// Ranges supplied from a reviewed measurement specification, in cm and inclusive.
export type MeasurementRange = { minCm: number; maxCm: number };

// The converter validates each configured key against the category's measurement definitions.
export type MeasurementRanges = Partial<
  Record<GarmentCategory, Partial<Record<MeasurementKey, MeasurementRange>>>
>;

export type MeasurementSource = {
  provider: string;
  provenance: "synthetic" | "provided_response";
  url: string | null;
  retrievedAt: string | null;
  declaredUnit: MeasurementUnit | null;
  verificationStatus: "unverified";
  reusePermission: "unknown";
};

export type MeasurementStatus =
  | "normalized"
  | "missing"
  | "invalid_value"
  | "out_of_range"
  | "unknown_unit"
  | "unit_conflict"
  | "unmapped";

export type MeasurementValue = {
  key: MeasurementKey | null;
  method: MeasurementMethod | null;
  rawLabel: string;
  rawValue: string | number | null;
  rawUnit: MeasurementUnit | null;
  normalizedCm: number | null;
  sequence: number | null;
  status: MeasurementStatus;
};

export type MeasurementProduct = {
  externalId: string;
  category: GarmentCategory | null;
  sourceCategory: { typeNumber: number; typeName: string };
  source: MeasurementSource;
};

export type ProductSize = {
  label: string;
  sequence: number | null;
  measurementKind: "garment";
  measurements: MeasurementValue[];
};

// All sizes and values inherit the source and verification state of this import.
export type ProductMeasurementImport = {
  product: MeasurementProduct;
  sizes: ProductSize[];
  // Unit normalization alone is insufficient for fit comparison.
  comparisonEligible: false;
};
