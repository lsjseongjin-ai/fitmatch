import type {
  GarmentCategory,
  MeasurementDefinition,
  MeasurementKey,
  MeasurementRange,
  MeasurementRanges,
  MeasurementUnit,
  MeasurementValue,
  ProductMeasurementImport,
  ProductSize,
} from "./model";

const categoryMappings = [
  { typeNumber: 5, typeName: "반소매티셔츠", category: "short_sleeve_tshirt" },
  { typeNumber: 6, typeName: "바지", category: "pants" },
] as const;

const measurementsByCategory: Record<
  GarmentCategory,
  ReadonlyMap<string, MeasurementDefinition>
> = {
  short_sleeve_tshirt: new Map([
    ["총장", { key: "body_length", method: "linear_length" }],
    ["어깨너비", { key: "shoulder_width", method: "linear_length" }],
    ["가슴단면", { key: "chest_flat_width", method: "flat_width" }],
    ["가슴둘레", { key: "chest_circumference", method: "circumference" }],
    ["소매길이", { key: "sleeve_length", method: "linear_length" }],
  ]),
  pants: new Map([
    ["총장", { key: "pants_length", method: "linear_length" }],
    ["허리단면", { key: "waist_flat_width", method: "flat_width" }],
    ["허리둘레", { key: "waist_circumference", method: "circumference" }],
    ["엉덩이단면", { key: "hip_flat_width", method: "flat_width" }],
    ["엉덩이둘레", { key: "hip_circumference", method: "circumference" }],
    ["허벅지단면", { key: "thigh_flat_width", method: "flat_width" }],
    ["허벅지둘레", { key: "thigh_circumference", method: "circumference" }],
    ["밑위", { key: "rise", method: "linear_length" }],
    ["밑단단면", { key: "hem_flat_width", method: "flat_width" }],
    ["밑단둘레", { key: "hem_circumference", method: "circumference" }],
    ["인심", { key: "inseam", method: "linear_length" }],
    ["인심길이", { key: "inseam", method: "linear_length" }],
  ]),
};

export type MusinsaConversionOptions = {
  productId: string;
  // Supply an observed success marker for the response version being imported.
  expectedResult: true | string | number;
  // Supply only when the source's measurement unit is independently known.
  declaredUnit?: MeasurementUnit;
  provenance: "synthetic" | "provided_response";
  // Supply a public URL with sensitive parameters removed and the actual retrieval time.
  sourceUrl?: string;
  retrievedAt?: string;
  measurementRanges?: MeasurementRanges;
};

type ConversionErrorCode =
  | "invalid_response"
  | "invalid_options"
  | "unsupported_measurement_range"
  | "upstream_failure"
  | "category_mismatch"
  | "duplicate_size"
  | "duplicate_measurement";

type ConversionFailure = {
  ok: false;
  error: { code: ConversionErrorCode; path: string };
};

export type MusinsaConversionResult =
  | ({ ok: true } & ProductMeasurementImport)
  | ConversionFailure;

function failure(path: string, code: ConversionErrorCode = "invalid_response"): ConversionFailure {
  return { ok: false, error: { code, path } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isNonnegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isOptionalSequence(value: unknown): value is number | undefined | null {
  return value == null || isNonnegativeInteger(value);
}

function isResultMarker(value: unknown): value is string | number | boolean {
  return typeof value === "boolean" ||
    isNonBlankString(value) ||
    (typeof value === "number" && Number.isFinite(value));
}

function normalizeLabel(label: string): string {
  return label.normalize("NFKC").replace(/\s+/g, "");
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function validateMeasurementRanges(ranges: MeasurementRanges | undefined): ConversionFailure | undefined {
  if (ranges === undefined) return;
  const path = "options.measurementRanges";
  if (!isRecord(ranges)) return failure(path, "invalid_options");

  for (const [category, categoryRanges] of Object.entries(ranges)) {
    const categoryPath = `${path}.${category}`;
    const definitions = Object.entries(measurementsByCategory)
      .find(([name]) => name === category)?.[1];
    if (!definitions) return failure(categoryPath, "unsupported_measurement_range");
    if (categoryRanges === undefined) continue;
    if (!isRecord(categoryRanges)) return failure(categoryPath, "invalid_options");

    const supportedKeys = new Set<string>(Array.from(definitions.values(), ({ key }) => key));
    for (const [key, range] of Object.entries(categoryRanges)) {
      const rangePath = `${categoryPath}.${key}`;
      if (!supportedKeys.has(key)) return failure(rangePath, "unsupported_measurement_range");
      if (range === undefined) continue;
      if (
        !isRecord(range) || !isPositiveNumber(range.minCm) ||
        !isPositiveNumber(range.maxCm) || range.minCm > range.maxCm
      ) {
        return failure(rangePath, "invalid_options");
      }
    }
  }
}

function isHttpSourceUrl(value: string): boolean {
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return url.username === "" && url.password === "";
  } catch {
    return false;
  }
}

const retrievalTimestamp = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function isRetrievalTimestamp(value: string): boolean {
  const date = retrievalTimestamp.exec(value)?.[1];
  if (!date || !Number.isFinite(Date.parse(value))) return false;
  // Date.parse can roll an invalid calendar day into the following month.
  const midnight = new Date(`${date}T00:00:00Z`);
  return midnight.toISOString().slice(0, 10) === date;
}

const measurementLiteral = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?:\s*(cm|in|inch))?$/i;
const centimetersPerInch = 2.54;

function decimalParts(value: number) {
  const [mantissa, exponent = "0"] = value.toString().split("e");
  const [integer, fraction = ""] = mantissa.split(".");
  return {
    coefficient: BigInt(integer + fraction),
    exponent: Number(exponent) - fraction.length,
  };
}

function isOutsideRange(value: number, unit: MeasurementUnit, range: MeasurementRange): boolean {
  if (unit !== "inch") return value < range.minCm || value > range.maxCm;

  // Compare the decimal values exactly on a common integer scale.
  const inches = decimalParts(value);
  const factor = decimalParts(centimetersPerInch);
  const minimum = decimalParts(range.minCm);
  const maximum = decimalParts(range.maxCm);
  const cmExponent = inches.exponent + factor.exponent;
  const commonExponent = Math.min(cmExponent, minimum.exponent, maximum.exponent);
  const scale = (exponent: number) => BigInt(10) ** BigInt(exponent - commonExponent);
  const centimeters = inches.coefficient * factor.coefficient * scale(cmExponent);

  return (
    centimeters < minimum.coefficient * scale(minimum.exponent) ||
    centimeters > maximum.coefficient * scale(maximum.exponent)
  );
}

function convertMeasurement(
  rawLabel: string,
  value: unknown,
  sequence: number | null,
  definition: MeasurementDefinition | undefined,
  declaredUnit: MeasurementUnit | undefined,
  range: MeasurementRange | undefined,
): MeasurementValue {
  const literal = typeof value === "string"
    ? value.normalize("NFKC").trim().match(measurementLiteral)
    : null;
  const suffix = literal?.[2]?.toLowerCase();
  const explicitUnit = suffix === "cm" ? "cm" : suffix ? "inch" : null;
  const rawUnit = explicitUnit ?? (
    typeof value === "number" || literal !== null ? declaredUnit ?? null : null
  );
  const rawValue = typeof value === "string" || (typeof value === "number" && Number.isFinite(value))
    ? value
    : null;
  const measurement = {
    key: definition?.key ?? null,
    method: definition?.method ?? null,
    rawLabel,
    rawValue,
    rawUnit,
    sequence,
    normalizedCm: null,
  };

  if (value == null || (typeof value === "string" && value.trim() === "")) {
    return { ...measurement, status: "missing" };
  }

  const numericValue = typeof value === "number" ? value : Number(literal?.[1]);
  if (!isPositiveNumber(numericValue)) {
    return { ...measurement, status: "invalid_value" };
  }
  if (explicitUnit && declaredUnit && explicitUnit !== declaredUnit) {
    return { ...measurement, status: "unit_conflict" };
  }
  if (!definition) return { ...measurement, status: "unmapped" };
  if (!rawUnit) return { ...measurement, status: "unknown_unit" };

  const normalizedCm = rawUnit === "inch" ? numericValue * centimetersPerInch : numericValue;
  if (!Number.isFinite(normalizedCm)) return { ...measurement, status: "invalid_value" };
  if (range && isOutsideRange(numericValue, rawUnit, range)) {
    return { ...measurement, status: "out_of_range" };
  }

  return { ...measurement, normalizedCm, status: "normalized" };
}

/**
 * Converts a caller-provided payload offline. An empty sizes array preserves
 * the product metadata and yields zero sizes. Comparison requires verification.
 */
export function convertMusinsaActualSize(
  response: unknown,
  options: MusinsaConversionOptions,
): MusinsaConversionResult {
  if (!isRecord(response)) return failure("$");
  if (!isRecord(response.meta)) return failure("meta");
  const { result } = response.meta;
  if (!isResultMarker(result)) return failure("meta.result");
  if (result !== options.expectedResult) return failure("meta.result", "upstream_failure");

  const { data } = response;
  if (!isRecord(data)) return failure("data");
  if (!isNonnegativeInteger(data.typeNumber)) return failure("data.typeNumber");
  if (!isNonBlankString(data.typeName)) return failure("data.typeName");
  if (!Array.isArray(data.sizes)) return failure("data.sizes");

  const typeName = normalizeLabel(data.typeName);
  const byTypeNumber = categoryMappings.find((entry) => entry.typeNumber === data.typeNumber);
  const byTypeName = categoryMappings.find((entry) => entry.typeName === typeName);
  if (byTypeNumber && byTypeName && byTypeNumber.category !== byTypeName.category) {
    return failure("data.typeName", "category_mismatch");
  }

  const { sourceUrl, retrievedAt, measurementRanges } = options;
  if (sourceUrl !== undefined && !isHttpSourceUrl(sourceUrl)) {
    return failure("options.sourceUrl", "invalid_options");
  }
  if (retrievedAt !== undefined && !isRetrievalTimestamp(retrievedAt)) {
    return failure("options.retrievedAt", "invalid_options");
  }
  const rangeError = validateMeasurementRanges(measurementRanges);
  if (rangeError) return rangeError;

  const category = byTypeNumber?.typeName === typeName ? byTypeNumber.category : null;
  const definitions = category ? measurementsByCategory[category] : undefined;
  const categoryRanges = category ? measurementRanges?.[category] : undefined;
  const sizeLabels = new Set<string>();
  const sizes: ProductSize[] = [];

  for (const [sizeIndex, row] of data.sizes.entries()) {
    const size: unknown = row;
    const path = `data.sizes[${sizeIndex}]`;
    if (!isRecord(size)) return failure(path);
    if (!isNonBlankString(size.name)) return failure(`${path}.name`);
    if (!isOptionalSequence(size.sequence)) return failure(`${path}.sequence`);
    if (!Array.isArray(size.items)) return failure(`${path}.items`);

    const sizeKey = size.name.normalize("NFKC").trim().replace(/\s+/g, " ").toUpperCase();
    if (sizeLabels.has(sizeKey)) return failure(`${path}.name`, "duplicate_size");
    sizeLabels.add(sizeKey);

    const measurementLabels = new Set<string>();
    const measurementKeys = new Set<MeasurementKey>();
    const measurements: MeasurementValue[] = [];
    for (const [itemIndex, entry] of size.items.entries()) {
      const item: unknown = entry;
      const itemPath = `${path}.items[${itemIndex}]`;
      if (!isRecord(item)) return failure(itemPath);
      if (!isNonBlankString(item.name)) return failure(`${itemPath}.name`);
      if (!isOptionalSequence(item.sequence)) return failure(`${itemPath}.sequence`);

      const labelKey = normalizeLabel(item.name);
      const definition = definitions?.get(labelKey);
      if (measurementLabels.has(labelKey) || (definition && measurementKeys.has(definition.key))) {
        return failure(`${itemPath}.name`, "duplicate_measurement");
      }
      measurementLabels.add(labelKey);
      if (definition) measurementKeys.add(definition.key);

      // Only the named garment measurement is used. Other provider fields are ignored.
      measurements.push(convertMeasurement(
        item.name,
        item.value,
        item.sequence ?? null,
        definition,
        options.declaredUnit,
        definition ? categoryRanges?.[definition.key] : undefined,
      ));
    }

    sizes.push({
      label: size.name,
      sequence: size.sequence ?? null,
      measurementKind: "garment",
      measurements,
    });
  }

  return {
    ok: true,
    product: {
      externalId: options.productId,
      category,
      sourceCategory: { typeNumber: data.typeNumber, typeName: data.typeName },
      source: {
        provider: "musinsa",
        provenance: options.provenance,
        url: sourceUrl ?? null,
        retrievedAt: retrievedAt ?? null,
        declaredUnit: options.declaredUnit ?? null,
        verificationStatus: "unverified",
        reusePermission: "unknown",
      },
    },
    sizes,
    comparisonEligible: false,
  };
}
