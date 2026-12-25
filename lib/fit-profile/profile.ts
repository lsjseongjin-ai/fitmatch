import { productMeasurementKeys, type MeasurementKey } from "../product-storage";
import { createSearchInput, type SearchInputs } from "../product-search";

export const fitProfileKey = "fitmatch-fit-profile:v1";
export const bodyFields = ["heightCm", "weightKg", "shoeMm"] as const;
export type BodyField = (typeof bodyFields)[number];
export type Measurements = Partial<Record<MeasurementKey, number>>;
export type FitProfile = {
  version: 1;
  variantId?: string;
  body: Partial<Record<BodyField, number>>;
  measurementsCm: Measurements;
  confirmed: boolean;
};
export type ProfileDraft = {
  body: Record<BodyField, string>;
  measurements: Record<MeasurementKey, string>;
  confirmed: boolean;
};
export const emptyProfile = (): ProfileDraft => ({
  body: { heightCm: "", weightKg: "", shoeMm: "" },
  measurements: { waist: "", hip: "", thigh: "", rise: "", hem: "", length: "" },
  confirmed: false,
});
const maximum = { heightCm: 300, weightKg: 500, shoeMm: 500 };
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const validNumber = (value: unknown, max: number): value is number => typeof value === "number" && Number.isFinite(value) && value > 0 && value <= max;

export function parseFitProfile(value: unknown): FitProfile | null {
  if (!record(value) || value.version !== 1 || !record(value.body) || !record(value.measurementsCm) || typeof value.confirmed !== "boolean") return null;
  const body: FitProfile["body"] = {};
  const measurementsCm: Measurements = {};
  for (const key of bodyFields) {
    const number = value.body[key];
    if (number === undefined) continue;
    if (!validNumber(number, maximum[key])) return null;
    body[key] = number;
  }
  for (const key of productMeasurementKeys) {
    const number = value.measurementsCm[key];
    if (number === undefined) continue;
    if (!validNumber(number, 300)) return null;
    measurementsCm[key] = number;
  }
  const count = Object.keys(measurementsCm).length;
  if (count !== 0 && (count < 3 || !value.confirmed)) return null;
  if (count === 0 && Object.keys(body).length === 0) return null;
  const linked = typeof value.variantId === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value.variantId);
  return { version: 1, body, measurementsCm, confirmed: count > 0, ...(linked ? {variantId:value.variantId as string} : {}) };
}

export function createFitProfile(draft: ProfileDraft): FitProfile | null {
  const body = Object.fromEntries(bodyFields.filter((key) => draft.body[key].trim() !== "").map((key) => [key, Number(draft.body[key])]));
  const measurementsCm = Object.fromEntries(productMeasurementKeys.filter((key) => draft.measurements[key].trim() !== "").map((key) => [key, Number(draft.measurements[key])]));
  return parseFitProfile({ version: 1, body, measurementsCm, confirmed: draft.confirmed });
}

type StorageReader = Pick<Storage, "getItem">;
export function readFitProfile(storage: StorageReader): FitProfile | null {
  try {
    const raw = storage.getItem(fitProfileKey);
    return raw === null ? null : parseFitProfile(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function profileSearchInputs(profile: FitProfile | null): SearchInputs | null {
  if (!profile || !profile.confirmed || Object.keys(profile.measurementsCm).length < 3) return null;
  return Object.fromEntries(productMeasurementKeys.flatMap((key) => {
    const value = profile.measurementsCm[key];
    return value === undefined ? [] : [[key, createSearchInput(String(value), "cm")]];
  }));
}

export function profileDraft(profile: FitProfile): ProfileDraft {
  const draft = emptyProfile();
  for (const key of bodyFields) draft.body[key] = profile.body[key]?.toString() ?? "";
  for (const key of productMeasurementKeys) draft.measurements[key] = profile.measurementsCm[key]?.toString() ?? "";
  draft.confirmed = profile.confirmed;
  return draft;
}
