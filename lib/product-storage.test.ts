import assert from "node:assert/strict";
import { test } from "node:test";
import { createProductStore, type Product } from "./product-storage";

const key = "fitmatch-products";
const existingProduct = {
  id: 1700000000001,
  name: "합성 기존 상품",
  brand: "FITMATCH 테스트",
  price: 59000,
  measurements: { waist: 40, hip: 52, thigh: 32, rise: 31, hem: 23, length: 104 },
  legacyNote: "보존할 추가 필드",
} satisfies Product & { legacyNote: string };
const newProduct: Product = {
  id: 1700000000002,
  name: "합성 신규 상품",
  brand: "FITMATCH 테스트",
  price: 49000,
  measurements: { waist: 39, hip: 51, thigh: 31, rise: 32, hem: 22, length: 102 },
};

function memoryStorage(raw: string | null = null) {
  let value = raw;
  let reads = 0;
  let writes = 0;
  const storage = {
    getItem(name: string) {
      assert.equal(name, key);
      reads++;
      return value;
    },
    setItem(name: string, next: string) {
      assert.equal(name, key);
      writes++;
      value = next;
    },
  };
  return {
    storage,
    get raw() { return value; },
    get reads() { return reads; },
    get writes() { return writes; },
  };
}

function openStore(getStorage: Parameters<typeof createProductStore>[0]) {
  const store = createProductStore(getStorage);
  store.subscribe(() => {});
  return store;
}

test("키가 없으면 빈 검색 후보로 시작하고 저장소는 읽기만 한다", () => {
  const io = memoryStorage();
  const store = createProductStore(() => io.storage);
  assert.deepEqual(store.getServerSnapshot(), { status: "loading", products: [] });
  assert.equal(io.reads, 0);

  const unsubscribe = store.subscribe(() => {});
  const loaded = store.getSnapshot();
  assert.deepEqual(loaded, { status: "ready", products: [] });
  unsubscribe();
  store.subscribe(() => {});

  assert.equal(store.getSnapshot(), loaded);
  assert.equal(io.reads, 1);
  assert.equal(io.writes, 0);
  assert.equal(io.raw, null);
});

test("정상 레거시 상품을 숫자 ID와 추가 필드 그대로 불러온다", () => {
  const raw = JSON.stringify([existingProduct], null, 2);
  const io = memoryStorage(raw);
  const store = openStore(() => io.storage);

  assert.deepEqual(store.getSnapshot(), { status: "ready", products: [existingProduct] });
  assert.equal(io.raw, raw);
  assert.equal(io.writes, 0);
});

test("깨진 JSON과 빈 문자열을 보존하고 이후 등록도 차단한다", () => {
  for (const raw of [JSON.stringify([existingProduct]).slice(0, -1), ""]) {
    const io = memoryStorage(raw);
    const store = openStore(() => io.storage);

    assert.deepEqual(store.getSnapshot(), { status: "blocked", reason: "invalid_json", products: [] });
    assert.equal(store.addProduct(newProduct), "blocked");
    assert.equal(io.raw, raw);
    assert.equal(io.writes, 0);
  }
});

test("배열이 아니거나 필수 실측이 누락된 JSON을 저장 가능한 상태로 취급하지 않는다", () => {
  const missingMeasurement = { ...existingProduct, measurements: { waist: 40 } };
  for (const raw of ["{}", "null", JSON.stringify([missingMeasurement])]) {
    const io = memoryStorage(raw);
    const store = openStore(() => io.storage);

    assert.deepEqual(store.getSnapshot(), { status: "blocked", reason: "invalid_products", products: [] });
    assert.equal(store.addProduct(newProduct), "blocked");
    assert.equal(io.raw, raw);
    assert.equal(io.writes, 0);
  }
});

test("일부 상품이 손상된 배열에서는 정상 항목만 읽고 전체 원문을 보존한다", () => {
  const raw = JSON.stringify([existingProduct, { ...newProduct, price: null }], null, 2);
  const io = memoryStorage(raw);
  const store = openStore(() => io.storage);

  assert.deepEqual(store.getSnapshot(), {
    status: "blocked",
    reason: "invalid_products",
    products: [existingProduct],
  });
  assert.equal(store.addProduct(newProduct), "blocked");
  assert.equal(io.raw, raw);
  assert.equal(io.writes, 0);
});

test("저장소 접근 및 읽기 예외를 차단 상태로 처리한다", () => {
  const denied = () => { throw new Error("SecurityError"); };
  const io = memoryStorage(JSON.stringify([existingProduct]));

  for (const getStorage of [denied, () => ({ ...io.storage, getItem: denied })]) {
    const store = openStore(getStorage);
    assert.deepEqual(store.getSnapshot(), { status: "blocked", reason: "read_failed", products: [] });
    assert.equal(store.addProduct(newProduct), "blocked");
  }
  assert.equal(io.writes, 0);
});

test("쓰기 실패 시 원본과 검색 후보를 유지하고 재시도를 허용한다", () => {
  const raw = JSON.stringify([existingProduct]);
  const io = memoryStorage(raw);
  let quotaExceeded = true;
  const store = openStore(() => ({
    ...io.storage,
    setItem(name, value) {
      if (quotaExceeded) throw new Error("QuotaExceededError");
      io.storage.setItem(name, value);
    },
  }));

  assert.equal(store.addProduct(newProduct), "write_failed");
  assert.equal(io.raw, raw);
  assert.equal(io.writes, 0);
  assert.deepEqual(store.getSnapshot(), { status: "ready", products: [existingProduct] });

  quotaExceeded = false;
  assert.equal(store.addProduct(newProduct), "saved");
  assert.deepEqual(JSON.parse(io.raw!), [existingProduct, newProduct]);
});

test("저장 성공 뒤에만 새 상품을 검색 후보에 추가하고 다시 열 때 복원한다", () => {
  const io = memoryStorage(JSON.stringify([existingProduct], null, 2));
  const store = createProductStore(() => io.storage);
  const observed: Array<readonly Product[]> = [];
  store.subscribe(() => {
    const snapshot = store.getSnapshot();
    if (snapshot.status === "ready") {
      assert.deepEqual(JSON.parse(io.raw!), snapshot.products);
      observed.push(snapshot.products);
    }
  });

  assert.equal(store.addProduct(newProduct), "saved");
  assert.equal(io.writes, 1);
  assert.deepEqual(observed, [[existingProduct], [existingProduct, newProduct]]);

  const refreshed = openStore(() => io.storage);
  assert.deepEqual(refreshed.getSnapshot(), { status: "ready", products: [existingProduct, newProduct] });
  assert.equal(io.writes, 1);
});

test("페이지를 연 뒤 저장소가 손상되어도 등록 시 원문을 덮어쓰지 않는다", () => {
  const io = memoryStorage(JSON.stringify([existingProduct]));
  const store = openStore(() => io.storage);
  io.storage.setItem(key, "[");

  assert.equal(store.addProduct(newProduct), "blocked");
  assert.deepEqual(store.getSnapshot(), { status: "blocked", reason: "invalid_json", products: [] });
  assert.equal(io.raw, "[");
  assert.equal(io.writes, 1);
});

test("등록 직전에 읽기가 실패하면 마지막으로 확인한 상품을 검색에 유지한다", () => {
  const raw = JSON.stringify([existingProduct]);
  const io = memoryStorage(raw);
  let accessDenied = false;
  const store = openStore(() => {
    if (accessDenied) throw new Error("SecurityError");
    return io.storage;
  });

  accessDenied = true;
  assert.equal(store.addProduct(newProduct), "blocked");
  assert.deepEqual(store.getSnapshot(), {
    status: "blocked",
    reason: "read_failed",
    products: [existingProduct],
  });
  assert.equal(io.raw, raw);
  assert.equal(io.writes, 0);
});

test("두 인스턴스가 순서대로 저장하면 앞선 등록을 읽어 보존한다", () => {
  const io = memoryStorage();
  const first = openStore(() => io.storage);
  const second = openStore(() => io.storage);

  assert.equal(first.addProduct(existingProduct), "saved");
  assert.equal(second.addProduct(newProduct), "saved");
  assert.deepEqual(JSON.parse(io.raw!), [existingProduct, newProduct]);
});

test("비유한 값이 든 상품을 JSON으로 저장하지 않는다", () => {
  const io = memoryStorage();
  const store = openStore(() => io.storage);

  assert.equal(store.addProduct({ ...newProduct, price: Infinity }), "invalid_product");
  assert.deepEqual(store.getSnapshot(), { status: "ready", products: [] });
  assert.equal(io.raw, null);
  assert.equal(io.writes, 0);
});
