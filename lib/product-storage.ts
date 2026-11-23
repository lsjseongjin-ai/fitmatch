const productStorageKey = "fitmatch-products";

export const productMeasurementKeys = [
  "waist",
  "hip",
  "thigh",
  "rise",
  "hem",
  "length",
] as const;

export type MeasurementKey = (typeof productMeasurementKeys)[number];

export type Product = {
  id: number;
  name: string;
  brand: string;
  price: number;
  measurements: Record<MeasurementKey, number>;
};

type StorageAccess = Pick<Storage, "getItem" | "setItem">;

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

function isProduct(value: unknown): value is Product {
  if (!isRecord(value)) return false;
  const { id, name, brand, price, measurements } = value;
  return (
    isFiniteNumber(id) &&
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

type SaveResult = "saved" | "blocked" | "invalid_product" | "write_failed";

export function createProductStore(getStorage: () => StorageAccess) {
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
    addProduct(product: Product): SaveResult {
      if (snapshot.status !== "ready") return "blocked";
      if (!isProduct(product)) return "invalid_product";

      // Refresh before appending. A localStorage read and write are separate operations.
      const latest = read();
      if (!latest.storage || latest.snapshot.status === "blocked") {
        publish(latest.snapshot);
        return "blocked";
      }

      const products = [...latest.snapshot.products, product];
      try {
        latest.storage.setItem(productStorageKey, JSON.stringify(products));
      } catch {
        publish(latest.snapshot);
        return "write_failed";
      }

      publish({ status: "ready", products });
      return "saved";
    },
  };
}
