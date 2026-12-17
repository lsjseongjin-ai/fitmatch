import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createProductStore,
  hasValidSizeLabels,
  type Product,
  type ProductDraft,
  type ProductWriteLocks,
} from "./product-storage";

const key = "fitmatch-products";
const writeLockName = `${key}:write`;
const existingProduct = {
  id: 1700000000001,
  name: "합성 기존 상품",
  brand: "FITMATCH 테스트",
  price: 59000,
  measurements: { waist: 40, hip: 52, thigh: 32, rise: 31, hem: 23, length: 104 },
  legacyNote: "보존할 추가 필드",
} satisfies Product & { legacyNote: string };
const newProductDraft = {
  name: "합성 신규 상품",
  brand: "FITMATCH 테스트",
  price: 49000,
  measurements: { waist: 39, hip: 51, thigh: 31, rise: 32, hem: 22, length: 102 },
} satisfies ProductDraft;
const newProduct: Product = { ...newProductDraft, id: 1700000000002 };
const multiSizeDraft = {
  ...newProductDraft,
  audience: "women",
  pantsType: "cotton",
  sizeLabel: "M",
  additionalSizes: [
    { sizeLabel: "L", measurements: { ...newProductDraft.measurements, waist: 41, length: 104 } },
    { sizeLabel: "L Tall", measurements: { ...newProductDraft.measurements, waist: 41, length: 110 } },
  ],
} satisfies ProductDraft;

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

function memoryLocks() {
  let tail = Promise.resolve();
  let held = false;
  let requests = 0;
  const api: ProductWriteLocks = {
    request(name, options, callback) {
      assert.equal(name, writeLockName);
      assert.deepEqual(options, { mode: "exclusive" });
      requests++;

      const result = tail.then(async () => {
        held = true;
        try {
          return await callback();
        } finally {
          held = false;
        }
      });
      tail = result.then(() => {}, () => {});
      return result;
    },
  };
  return {
    api,
    get held() { return held; },
    get requests() { return requests; },
  };
}

function latch() {
  let release = () => {};
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  return { waiting, release };
}

function openStore(
  getStorage: Parameters<typeof createProductStore>[0],
  getLocks?: () => ProductWriteLocks | undefined,
  now = () => newProduct.id,
) {
  const defaultLocks = getLocks ? undefined : memoryLocks().api;
  const store = createProductStore(getStorage, getLocks ?? (() => defaultLocks), now);
  store.subscribe(() => {});
  return store;
}

test("키가 없으면 빈 검색 후보로 시작하고 저장소는 읽기만 한다", () => {
  const io = memoryStorage();
  const store = createProductStore(() => io.storage, () => memoryLocks().api);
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

test("사이즈가 하나일 때만 라벨 생략을 허용하고 복수 라벨은 정규화해 비교한다", () => {
  assert.equal(hasValidSizeLabels([]), false);
  assert.equal(hasValidSizeLabels([""]), true);
  assert.equal(hasValidSizeLabels(["", "M"]), false);
  assert.equal(hasValidSizeLabels(["M Tall", " ｍ  tall "]), false);
  assert.equal(hasValidSizeLabels(["M", "M Tall", "L"]), true);
});

test("기존 상품을 유지하면서 복수 사이즈와 분류를 상품 하나로 저장하고 복원한다", async () => {
  const io = memoryStorage(JSON.stringify([existingProduct]));
  const locks = memoryLocks();
  const store = openStore(() => io.storage, () => locks.api);
  assert.equal(await store.addProduct(multiSizeDraft), "saved");
  const products = [existingProduct, { ...multiSizeDraft, id: newProduct.id }];
  assert.deepEqual(JSON.parse(io.raw!), products);
  assert.deepEqual(openStore(() => io.storage).getSnapshot(), { status: "ready", products });
  assert.equal(locks.requests, 1);
  assert.equal(io.writes, 1);
});

test("복수 사이즈의 누락·중복 라벨과 잘못된 실측은 상품 전체를 저장 전에 차단한다", async () => {
  const io = memoryStorage(JSON.stringify([existingProduct]));
  const locks = memoryLocks();
  const store = openStore(() => io.storage, () => locks.api);
  const [large, tall] = multiSizeDraft.additionalSizes;
  for (const draft of [
    { ...multiSizeDraft, sizeLabel: undefined },
    { ...multiSizeDraft, additionalSizes: [{ ...large, sizeLabel: "  " }] },
    { ...multiSizeDraft, additionalSizes: [{ ...large, sizeLabel: " ｍ " }] },
    { ...multiSizeDraft, additionalSizes: [large, tall, { ...tall, sizeLabel: "Ｌ  tall" }] },
    ...[0, -1, Infinity, NaN].map((length) => ({
      ...multiSizeDraft, additionalSizes: [{ ...large, measurements: { ...large.measurements, length } }],
    })),
  ]) {
    assert.equal(await store.addProduct(draft), "invalid_product");
  }
  assert.equal(locks.requests, 0);
  assert.equal(io.writes, 0);
  assert.deepEqual(JSON.parse(io.raw!), [existingProduct]);
});

test("손상된 추가 사이즈나 분류가 있으면 정상 상품만 불러오고 원문을 보존한다", async () => {
  for (const invalidFields of [
    { additionalSizes: null },
    { additionalSizes: [null] },
    { additionalSizes: [{ sizeLabel: "L", measurements: { waist: 42 } }] },
    { additionalSizes: [{ sizeLabel: "m", measurements: newProductDraft.measurements }] },
    { audience: "unknown" },
    { pantsType: "jacket" },
  ]) {
    const raw = JSON.stringify([existingProduct, { ...multiSizeDraft, id: newProduct.id, ...invalidFields }], null, 2);
    const io = memoryStorage(raw);
    const store = openStore(() => io.storage);
    assert.deepEqual(store.getSnapshot(), { status: "blocked", reason: "invalid_products", products: [existingProduct] });
    assert.equal(await store.addProduct(newProductDraft), "blocked");
    assert.equal(io.writes, 0);
    assert.equal(io.raw, raw);
  }
});

test("잠금 대기 중 중첩된 사이즈 입력이 바뀌어도 검증한 라벨과 실측을 저장한다", async () => {
  const io = memoryStorage();
  const locks = memoryLocks();
  const store = openStore(() => io.storage, () => locks.api);
  const draft = structuredClone(multiSizeDraft);
  const save = store.addProduct(draft);
  assert.equal(locks.requests, 1);
  assert.equal(io.writes, 0);
  draft.additionalSizes[0].sizeLabel = "M";
  draft.additionalSizes[0].measurements.waist = -1;
  draft.additionalSizes.pop();

  assert.equal(await save, "saved");
  assert.deepEqual(JSON.parse(io.raw!), [{ ...multiSizeDraft, id: newProduct.id }]);
});

test("깨진 JSON과 빈 문자열을 보존하고 이후 등록도 차단한다", async () => {
  for (const raw of [JSON.stringify([existingProduct]).slice(0, -1), ""]) {
    const io = memoryStorage(raw);
    const store = openStore(() => io.storage);

    assert.deepEqual(store.getSnapshot(), { status: "blocked", reason: "invalid_json", products: [] });
    assert.equal(await store.addProduct(newProductDraft), "blocked");
    assert.equal(io.raw, raw);
    assert.equal(io.writes, 0);
  }
});

test("배열이 아니거나 필수 실측이 누락된 JSON을 저장 가능한 상태로 취급하지 않는다", async () => {
  const missingMeasurement = { ...existingProduct, measurements: { waist: 40 } };
  for (const raw of ["{}", "null", JSON.stringify([missingMeasurement])]) {
    const io = memoryStorage(raw);
    const store = openStore(() => io.storage);

    assert.deepEqual(store.getSnapshot(), { status: "blocked", reason: "invalid_products", products: [] });
    assert.equal(await store.addProduct(newProductDraft), "blocked");
    assert.equal(io.raw, raw);
    assert.equal(io.writes, 0);
  }
});

test("일부 상품이 손상된 배열에서는 정상 항목만 읽고 전체 원문을 보존한다", async () => {
  const raw = JSON.stringify([existingProduct, { ...newProduct, price: null }], null, 2);
  const io = memoryStorage(raw);
  const store = openStore(() => io.storage);

  assert.deepEqual(store.getSnapshot(), {
    status: "blocked",
    reason: "invalid_products",
    products: [existingProduct],
  });
  assert.equal(await store.addProduct(newProductDraft), "blocked");
  assert.equal(io.raw, raw);
  assert.equal(io.writes, 0);
});

test("저장소 접근 및 읽기 예외를 차단 상태로 처리한다", async () => {
  const denied = () => { throw new Error("SecurityError"); };
  const io = memoryStorage(JSON.stringify([existingProduct]));

  for (const getStorage of [denied, () => ({ ...io.storage, getItem: denied })]) {
    const store = openStore(getStorage);
    assert.deepEqual(store.getSnapshot(), { status: "blocked", reason: "read_failed", products: [] });
    assert.equal(await store.addProduct(newProductDraft), "blocked");
  }
  assert.equal(io.writes, 0);
});

test("쓰기 실패 시 원본과 검색 후보를 유지하고 재시도를 허용한다", async () => {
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

  assert.equal(await store.addProduct(newProductDraft), "write_failed");
  assert.equal(io.raw, raw);
  assert.equal(io.writes, 0);
  assert.deepEqual(store.getSnapshot(), { status: "ready", products: [existingProduct] });

  quotaExceeded = false;
  assert.equal(await store.addProduct(newProductDraft), "saved");
  assert.deepEqual(JSON.parse(io.raw!), [existingProduct, newProduct]);
});

test("저장 성공 뒤에만 새 상품을 검색 후보에 추가하고 다시 열 때 복원한다", async () => {
  const io = memoryStorage(JSON.stringify([existingProduct], null, 2));
  const store = createProductStore(() => io.storage, () => memoryLocks().api, () => newProduct.id);
  const observed: Array<readonly Product[]> = [];
  store.subscribe(() => {
    const snapshot = store.getSnapshot();
    if (snapshot.status === "ready") {
      assert.deepEqual(JSON.parse(io.raw!), snapshot.products);
      observed.push(snapshot.products);
    }
  });

  assert.equal(await store.addProduct(newProductDraft), "saved");
  assert.equal(io.writes, 1);
  assert.deepEqual(observed, [[existingProduct], [existingProduct, newProduct]]);

  const refreshed = openStore(() => io.storage);
  assert.deepEqual(refreshed.getSnapshot(), { status: "ready", products: [existingProduct, newProduct] });
  assert.equal(io.writes, 1);
});

test("페이지를 연 뒤 저장소가 손상되어도 등록 시 원문을 덮어쓰지 않는다", async () => {
  const io = memoryStorage(JSON.stringify([existingProduct]));
  const store = openStore(() => io.storage);
  io.storage.setItem(key, "[");

  assert.equal(await store.addProduct(newProductDraft), "blocked");
  assert.deepEqual(store.getSnapshot(), { status: "blocked", reason: "invalid_json", products: [] });
  assert.equal(io.raw, "[");
  assert.equal(io.writes, 1);
});

test("등록 직전에 읽기가 실패하면 마지막으로 확인한 상품을 검색에 유지한다", async () => {
  const raw = JSON.stringify([existingProduct]);
  const io = memoryStorage(raw);
  let accessDenied = false;
  const store = openStore(() => {
    if (accessDenied) throw new Error("SecurityError");
    return io.storage;
  });

  accessDenied = true;
  assert.equal(await store.addProduct(newProductDraft), "blocked");
  assert.deepEqual(store.getSnapshot(), {
    status: "blocked",
    reason: "read_failed",
    products: [existingProduct],
  });
  assert.equal(io.raw, raw);
  assert.equal(io.writes, 0);
});

test("두 인스턴스가 순서대로 저장하면 앞선 등록을 읽어 보존한다", async () => {
  const io = memoryStorage(JSON.stringify([existingProduct]));
  const first = openStore(() => io.storage);
  const second = openStore(() => io.storage);
  const secondDraft = { ...newProductDraft, name: "합성 후속 상품" };

  assert.equal(await first.addProduct(newProductDraft), "saved");
  assert.equal(await second.addProduct(secondDraft), "saved");
  assert.deepEqual(JSON.parse(io.raw!), [
    existingProduct,
    newProduct,
    { ...secondDraft, id: newProduct.id + 1 },
  ]);
});

test("같은 시각의 두 등록 요청을 순서대로 잠금 안에서 읽고 저장한다", async () => {
  const existingProducts = [existingProduct, { ...existingProduct, name: "기존 중복 ID 상품" }];
  const raw = JSON.stringify(existingProducts, null, 2);
  const io = memoryStorage(raw);
  const locks = memoryLocks();
  const operations: string[] = [];
  let checkLock = false;
  const getStorage = () => ({
    getItem(name: string) {
      if (checkLock) {
        assert.equal(locks.held, true);
        operations.push("read");
      }
      return io.storage.getItem(name);
    },
    setItem(name: string, value: string) {
      assert.equal(locks.held, true);
      operations.push("write");
      io.storage.setItem(name, value);
    },
  });
  const sameTime = () => {
    assert.equal(locks.held, true);
    return existingProduct.id;
  };
  const acquired = latch();
  const release = latch();
  const firstLocks: ProductWriteLocks = {
    async request(name, options, callback) {
      return locks.api.request(name, options, async () => {
        acquired.release();
        await release.waiting;
        return callback();
      });
    },
  };
  const first = openStore(getStorage, () => firstLocks, sameTime);
  const second = openStore(getStorage, () => locks.api, sameTime);

  checkLock = true;
  const secondDraft = { ...newProductDraft, name: "합성 동시 등록 상품" };
  const firstSave = first.addProduct(newProductDraft);
  await acquired.waiting;
  const secondSave = second.addProduct(secondDraft);
  try {
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(locks.held, true);
    assert.equal(locks.requests, 2);
    assert.deepEqual(operations, []);
    assert.equal(io.raw, raw);
    assert.equal(io.writes, 0);
  } finally {
    release.release();
  }

  assert.deepEqual(await Promise.all([firstSave, secondSave]), ["saved", "saved"]);
  assert.deepEqual(operations, ["read", "write", "read", "write"]);
  assert.equal(io.writes, 2);
  const expected = [
    ...existingProducts,
    newProduct,
    { ...secondDraft, id: newProduct.id + 1 },
  ];
  assert.deepEqual(JSON.parse(io.raw!), expected);
  assert.deepEqual(second.getSnapshot(), { status: "ready", products: expected });

  checkLock = false;
  assert.deepEqual(openStore(getStorage).getSnapshot(), { status: "ready", products: expected });
});

test("잠금을 기다리는 동안 생긴 손상도 실제 쓰기 전에 확인한다", async () => {
  const io = memoryStorage(JSON.stringify([existingProduct]));
  const locks = memoryLocks();
  const store = openStore(() => io.storage, () => locks.api);
  const acquired = latch();
  const release = latch();
  const holding = locks.api.request(writeLockName, { mode: "exclusive" }, async () => {
    acquired.release();
    await release.waiting;
    io.storage.setItem(key, "[");
  });
  await acquired.waiting;

  const saving = store.addProduct(newProductDraft);
  release.release();
  await holding;

  assert.equal(await saving, "blocked");
  assert.equal(io.raw, "[");
  assert.equal(io.writes, 1);
  assert.deepEqual(store.getSnapshot(), { status: "blocked", reason: "invalid_json", products: [] });
});

test("잠금을 지원하지 않으면 기존 상품을 조회할 수 있고 원문은 바뀌지 않는다", async () => {
  const raw = JSON.stringify([existingProduct], null, 2);
  const io = memoryStorage(raw);
  const store = openStore(() => io.storage, () => undefined);

  assert.equal(await store.addProduct(newProductDraft), "lock_unavailable");
  assert.deepEqual(store.getSnapshot(), { status: "ready", products: [existingProduct] });
  assert.equal(io.raw, raw);
  assert.equal(io.reads, 1);
  assert.equal(io.writes, 0);
});

test("잠금 접근과 요청 실패 모두 쓰기 없이 끝나고 다시 시도할 수 있다", async () => {
  const failed = () => { throw new Error("SecurityError"); };
  const rejected: ProductWriteLocks = {
    request() { return Promise.reject(new Error("AbortError")); },
  };

  for (const getFailedLocks of [failed, () => rejected]) {
    const raw = JSON.stringify([existingProduct], null, 2);
    const io = memoryStorage(raw);
    let getLocks: () => ProductWriteLocks = getFailedLocks;
    const store = openStore(() => io.storage, () => getLocks());

    assert.equal(await store.addProduct(newProductDraft), "lock_failed");
    assert.deepEqual(store.getSnapshot(), { status: "ready", products: [existingProduct] });
    assert.equal(io.raw, raw);
    assert.equal(io.reads, 1);
    assert.equal(io.writes, 0);

    getLocks = () => memoryLocks().api;
    assert.equal(await store.addProduct(newProductDraft), "saved");
    assert.equal(io.writes, 1);
    assert.deepEqual(JSON.parse(io.raw!), [existingProduct, newProduct]);
  }
});

test("구분할 수 있는 숫자 ID를 확보하지 못하면 원문을 보존한다", async () => {
  const largestId = { ...existingProduct, id: Number.MAX_SAFE_INTEGER };
  const raw = JSON.stringify([largestId], null, 2);

  for (const unavailableId of [NaN, Number.MAX_SAFE_INTEGER]) {
    const io = memoryStorage(raw);
    const store = openStore(() => io.storage, undefined, () => unavailableId);
    assert.equal(await store.addProduct(newProductDraft), "id_unavailable");
    assert.equal(io.raw, raw);
    assert.equal(io.writes, 0);
  }
});

test("가격 0과 유한한 소수 가격을 등록하고 그대로 복원한다", async () => {
  for (const price of [0, 49000.125]) {
    const io = memoryStorage();
    const store = openStore(() => io.storage);

    assert.equal(await store.addProduct({ ...newProductDraft, price }), "saved");
    assert.equal(io.writes, 1);
    assert.deepEqual(openStore(() => io.storage).getSnapshot(), {
      status: "ready",
      products: [{ ...newProduct, price }],
    });
  }
});

test("새 상품의 음수와 비유한 가격은 잠금 요청과 저장 전에 거부한다", async () => {
  const io = memoryStorage();
  const locks = memoryLocks();
  const store = openStore(() => io.storage, () => locks.api);

  for (const price of [-1, NaN, Infinity, -Infinity]) {
    assert.equal(await store.addProduct({ ...newProductDraft, price }), "invalid_product");
  }

  assert.deepEqual(store.getSnapshot(), { status: "ready", products: [] });
  assert.equal(locks.requests, 0);
  assert.equal(io.raw, null);
  assert.equal(io.writes, 0);
});

test("잠금 대기 중 요청 객체의 가격이 바뀌어도 검증한 가격을 저장한다", async () => {
  const io = memoryStorage();
  const locks = memoryLocks();
  const store = openStore(() => io.storage, () => locks.api);
  const draft = { ...newProductDraft, price: 0 };

  const save = store.addProduct(draft);
  assert.equal(locks.requests, 1);
  assert.equal(io.writes, 0);
  draft.price = -1;

  assert.equal(await save, "saved");
  assert.deepEqual(JSON.parse(io.raw!), [{ ...newProduct, price: 0 }]);
});

test("이전 버전에서 저장한 유한한 음수 가격과 숫자 ID를 보존한다", async () => {
  const legacyProduct = { ...existingProduct, price: -100 };
  const raw = JSON.stringify([legacyProduct], null, 2);
  const io = memoryStorage(raw);
  const store = openStore(() => io.storage);

  assert.deepEqual(store.getSnapshot(), { status: "ready", products: [legacyProduct] });
  assert.equal(io.raw, raw);
  assert.equal(io.writes, 0);

  assert.equal(await store.addProduct(newProductDraft), "saved");
  assert.deepEqual(JSON.parse(io.raw!), [legacyProduct, newProduct]);
  assert.equal(io.writes, 1);
});
