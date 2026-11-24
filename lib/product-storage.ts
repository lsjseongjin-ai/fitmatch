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

export type ProductDraft = {
  name: string;
  brand: string;
  price: number;
  measurements: Record<MeasurementKey, number>;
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

function isProductDraft(value: unknown): value is ProductDraft {
  if (!isRecord(value)) return false;
  const { name, brand, price, measurements } = value;
  return (
    typeof name === "string" && name.trim() !== "" &&
    typeof brand === "string" && brand.trim() !== "" &&
    isFiniteNumber(price) &&
    isRecord(measurements) &&
    productMeasurementKeys.every((key) => {
      const amount = measurements[key];
      return isFiniteNumber(amount) && amount > 0;
    })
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
