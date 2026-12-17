import { normalizeLabel } from "./catalog/labels";
import { hasValidAttributes, type PantsAttributes } from "./pants/attributes";

const productStorageKey = "fitmatch-products";
const productWriteLock = "fitmatch-products:write";

export const productMeasurementKeys = [
  "waist",
  "hip",
  "thigh",
  "rise",
  "hem",
  "length",
] as const;

export type MeasurementKey = (typeof productMeasurementKeys)[number];

export type ProductSize = {
  sizeLabel: string;
  measurements: Record<MeasurementKey, number>;
};

export type ProductDraft = PantsAttributes & {
  name: string;
  brand: string;
  price: number;
  measurements: Record<MeasurementKey, number>;
  additionalSizes?: ProductSize[];
};

export type Product = ProductDraft & { id: number };

type StorageAccess = Pick<Storage, "getItem" | "setItem">;

export type ProductWriteLocks = {
  request<T>(name: string, options: { mode: "exclusive" }, callback: () => T): Promise<T>;
};

type LoadedSnapshot =
  | { status: "ready"; products: readonly Product[] }
  | {
      status: "blocked";
      reason: "invalid_json" | "invalid_products" | "read_failed";
      products: readonly Product[];
    };

type ProductSnapshot =
  | { status: "loading"; products: readonly Product[] }
  | LoadedSnapshot;

const initialSnapshot: ProductSnapshot = { status: "loading", products: [] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isValidRegistrationPrice(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

export function hasValidMeasurements(value: unknown): boolean {
  return isRecord(value) && productMeasurementKeys.every((key) => {
    const amount = value[key];
    return isFiniteNumber(amount) && amount > 0;
  });
}

export function hasValidSizeLabels(labels: readonly string[]): boolean {
  if (labels.length === 0) return false;
  if (labels.length === 1) return true;
  const normalized = labels.map(normalizeLabel);
  return !normalized.includes("") && new Set(normalized).size === labels.length;
}

function hasValidAdditionalSizes(sizeLabel: unknown, additionalSizes: unknown): boolean {
  if (additionalSizes === undefined) return true;
  if (!Array.isArray(additionalSizes)) return false;
  if (additionalSizes.length === 0) return true;
  if (typeof sizeLabel !== "string") return false;

  const labels = [sizeLabel];
  for (const size of additionalSizes) {
    if (!isRecord(size) || typeof size.sizeLabel !== "string" || !hasValidMeasurements(size.measurements)) {
      return false;
    }
    labels.push(size.sizeLabel);
  }
  return hasValidSizeLabels(labels);
}

function isProductDraft(value: unknown): value is ProductDraft {
  if (!isRecord(value)) return false;
  const { name, brand, price, measurements } = value;
  return (
    typeof name === "string" && name.trim() !== "" &&
    typeof brand === "string" && brand.trim() !== "" &&
    isFiniteNumber(price) &&
    hasValidAttributes(value) &&
    hasValidMeasurements(measurements) &&
    hasValidAdditionalSizes(value.sizeLabel, value.additionalSizes)
  );
}

function isProduct(value: unknown): value is Product {
  return isRecord(value) && isFiniteNumber(value.id) && isProductDraft(value);
}

function decodeProducts(raw: string | null): LoadedSnapshot {
  if (raw === null) return { status: "ready", products: [] };

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { status: "blocked", reason: "invalid_json", products: [] };
  }

  if (!Array.isArray(value)) {
    return { status: "blocked", reason: "invalid_products", products: [] };
  }

  const products = value.filter(isProduct);
  if (products.length !== value.length) {
    return { status: "blocked", reason: "invalid_products", products };
  }
  return { status: "ready", products };
}

type LockedSaveOutcome =
  | { result: "saved" | "blocked" | "write_failed"; snapshot: LoadedSnapshot }
  | { result: "id_unavailable" };

type SaveResult = LockedSaveOutcome["result"] | "invalid_product" | "lock_unavailable" | "lock_failed";

export function createProductStore(
  getStorage: () => StorageAccess,
  getLocks: () => ProductWriteLocks | undefined,
  now: () => number = Date.now
) {
  let snapshot: ProductSnapshot = initialSnapshot;
  const listeners = new Set<() => void>();

  function publish(next: ProductSnapshot) {
    snapshot = next;
    for (const listener of listeners) listener();
  }

  function read() {
    try {
      const storage = getStorage();
      return { storage, snapshot: decodeProducts(storage.getItem(productStorageKey)) };
    } catch {
      return {
        storage: null,
        snapshot: { status: "blocked", reason: "read_failed", products: snapshot.products } as const,
      };
    }
  }

  function saveUnderLock(draft: ProductDraft): LockedSaveOutcome {
    const latest = read();
    if (!latest.storage || latest.snapshot.status === "blocked") {
      return { result: "blocked", snapshot: latest.snapshot };
    }

    const existingIds = new Set(latest.snapshot.products.map((product) => product.id));
    let id = now();
    while (Number.isSafeInteger(id) && existingIds.has(id)) {
      id += 1;
    }
    if (!Number.isSafeInteger(id)) return { result: "id_unavailable" };

    const products = [...latest.snapshot.products, { ...draft, id }];
    try {
      latest.storage.setItem(productStorageKey, JSON.stringify(products));
    } catch {
      return { result: "write_failed", snapshot: latest.snapshot };
    }

    return { result: "saved", snapshot: { status: "ready", products } };
  }

  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => initialSnapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (snapshot.status === "loading") publish(read().snapshot);
      return () => {
        listeners.delete(listener);
      };
    },
    async addProduct(draft: ProductDraft): Promise<SaveResult> {
      if (snapshot.status !== "ready") return "blocked";
      // Keep reading legacy finite prices while enforcing the current rule on new registrations.
      if (!isProductDraft(draft) || !isValidRegistrationPrice(draft.price)) return "invalid_product";
      const submittedDraft = { ...draft, measurements: { ...draft.measurements } };
      if (draft.additionalSizes) {
        submittedDraft.additionalSizes = draft.additionalSizes.map(({ sizeLabel, measurements }) => ({
          sizeLabel,
          measurements: { ...measurements },
        }));
      }

      let outcome: LockedSaveOutcome;
      try {
        const locks = getLocks();
        if (typeof locks?.request !== "function") return "lock_unavailable";
        outcome = await locks.request(productWriteLock, { mode: "exclusive" }, () => saveUnderLock(submittedDraft));
      } catch {
        return "lock_failed";
      }

      if ("snapshot" in outcome) publish(outcome.snapshot);
      return outcome.result;
    },
  };
}
