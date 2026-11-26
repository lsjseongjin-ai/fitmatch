import type { MeasurementUnit } from "./model";

const retrievalTimestamp = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const measurementLiteral = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?:\s*(cm|in|inch))?$/i;

export const centimetersPerInch = 2.54;

export function isRetrievalTimestamp(value: string): boolean {
  const date = retrievalTimestamp.exec(value)?.[1];
  if (!date || !Number.isFinite(Date.parse(value))) return false;
  // Date.parse can roll an invalid calendar day into the following month.
  const midnight = new Date(`${date}T00:00:00Z`);
  return midnight.toISOString().slice(0, 10) === date;
}

export function parseMeasurementValue(value: unknown, declaredUnit?: MeasurementUnit) {
  const literal = typeof value === "string"
    ? value.normalize("NFKC").trim().match(measurementLiteral)
    : null;
  const suffix = literal?.[2]?.toLowerCase();
  const explicitUnit = suffix === "cm" ? "cm" : suffix ? "inch" : null;
  const rawUnit = explicitUnit ?? (
    typeof value === "number" || literal !== null ? declaredUnit ?? null : null
  );
  const numericValue = typeof value === "number" ? value : Number(literal?.[1]);
  return { explicitUnit, rawUnit, numericValue };
}

export function normalizeMeasurementToCm(value: number, unit: MeasurementUnit): number {
  return unit === "inch" ? value * centimetersPerInch : value;
}
