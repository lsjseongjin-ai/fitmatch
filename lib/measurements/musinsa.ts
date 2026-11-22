import type {
  GarmentCategory,
  MeasurementDefinition,
  MeasurementKey,
  MeasurementUnit,
  MeasurementValue,
  ProductMeasurementImport,
  ProductSize,
} from "./model";

const categoryByType = new Map<number, GarmentCategory>([
  [5, "short_sleeve_tshirt"],
  [6, "pants"],
]);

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
};

type ConversionErrorCode =
  | "invalid_response"
  | "upstream_failure"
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

const measurementLiteral = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?:\s*(cm|in|inch))?$/i;

function convertMeasurement(
  rawLabel: string,
  value: unknown,
  sequence: number | null,
  definition: MeasurementDefinition | undefined,
  declaredUnit: MeasurementUnit | undefined,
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
  if (!Number.isFinite(numericValue) || numericValue <= 0) {
    return { ...measurement, status: "invalid_value" };
  }
  if (explicitUnit && declaredUnit && explicitUnit !== declaredUnit) {
    return { ...measurement, status: "unit_conflict" };
  }
  if (!definition) return { ...measurement, status: "unmapped" };
  if (!rawUnit) return { ...measurement, status: "unknown_unit" };

  const normalizedCm = rawUnit === "inch" ? numericValue * 2.54 : numericValue;
  if (!Number.isFinite(normalizedCm)) return { ...measurement, status: "invalid_value" };

  return { ...measurement, normalizedCm, status: "normalized" };
}

/** Converts an already parsed, caller-provided payload without fetching anything. */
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

  const category = categoryByType.get(data.typeNumber) ?? null;
  const definitions = category ? measurementsByCategory[category] : undefined;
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

    const measurementKeys = new Set<MeasurementKey>();
    const measurements: MeasurementValue[] = [];
    for (const [itemIndex, entry] of size.items.entries()) {
      const item: unknown = entry;
      const itemPath = `${path}.items[${itemIndex}]`;
      if (!isRecord(item)) return failure(itemPath);
      if (!isNonBlankString(item.name)) return failure(`${itemPath}.name`);
      if (!isOptionalSequence(item.sequence)) return failure(`${itemPath}.sequence`);

      const labelKey = item.name.normalize("NFKC").replace(/\s+/g, "");
      const definition = definitions?.get(labelKey);
      if (definition) {
        if (measurementKeys.has(definition.key)) {
          return failure(`${itemPath}.name`, "duplicate_measurement");
        }
        measurementKeys.add(definition.key);
      }

      // Only the named garment measurement is used. Other provider fields are ignored.
      measurements.push(convertMeasurement(
        item.name,
        item.value,
        item.sequence ?? null,
        definition,
        options.declaredUnit,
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
        declaredUnit: options.declaredUnit ?? null,
        verificationStatus: "unverified",
        reusePermission: "unknown",
      },
    },
    sizes,
  };
}
