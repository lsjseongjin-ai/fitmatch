import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProductWriteLocks } from "../product-storage";
import type { MyFitDraft } from "./catalog";
import { createMyFitStore, myFitStorageKey } from "./storage";

const existingProductsKey = "fitmatch-products";
const existingProductsRaw = '[{"id":1,"name":"기존 홈 상품"}]';

const selected = {
  query: "루프웨어 데일리 티셔츠",
  purchasedSizeLabel: "M",
  selection: {
    variantId: "demo-tee-black",
    sizeId: "demo-tee-black-m",
    brand: "루프웨어",
    modelName: "데일리 티셔츠",
    variantLabel: "블랙 · 2026",
  },
} satisfies MyFitDraft;

const unmatched = { query: "예전에 구입한 셔츠", purchasedSizeLabel: "S" } satisfies MyFitDraft;

function memoryStorage(raw: string | null = null) {
  const contents = new Map([[existingProductsKey, existingProductsRaw]]);
  if (raw !== null) contents.set(myFitStorageKey, raw);
  let writes = 0;
  let failRead = false;
  let failWrite = false;
  const storage = {
    getItem(key: string) {
      if (failRead) throw new Error("SecurityError");
      return contents.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      assert.equal(key, myFitStorageKey);
      if (failWrite) throw new Error("QuotaExceededError");
      contents.set(key, value);
      writes++;
    },
  };
  return {
    storage,
    contents,
    get raw() { return contents.get(myFitStorageKey); },
    get writes() { return writes; },
    set failRead(value: boolean) { failRead = value; },
    set failWrite(value: boolean) { failWrite = value; },
  };
}

function mockLocks() {
  let tail = Promise.resolve();
  const locks: ProductWriteLocks = {
    request(name, options, write) {
      assert.equal(name, `${myFitStorageKey}:write`);
      assert.deepEqual(options, { mode: "exclusive" });
      const result = tail.then(write);
      tail = result.then(() => {}, () => {});
      return result;
    },
  };
  return locks;
}

function openStore(io: ReturnType<typeof memoryStorage>, locks = mockLocks()) {
  const store = createMyFitStore(() => io.storage, () => locks);
  store.subscribe(() => {});
  return store;
}

test("옷장 등록 후 다시 열면 선택 상품과 미확정 항목을 복원하고 기존 상품 키를 보존한다", async () => {
  const io = memoryStorage();
  const store = openStore(io);
  assert.deepEqual(store.getServerSnapshot(), { status: "loading", entries: [] });
  assert.deepEqual(store.getSnapshot(), { status: "ready", entries: [] });
  assert.equal(io.writes, 0);

  assert.equal(await store.add(selected), "saved");
  assert.equal(await store.add(unmatched), "saved");
  const { entries } = store.getSnapshot();
  assert.deepEqual(entries.map(({ query, purchasedSizeLabel, selection }) => ({ query, purchasedSizeLabel, selection })), [
    selected,
    { ...unmatched, selection: undefined },
  ]);
  assert.ok(entries[0].id);
  assert.notEqual(entries[0].id, entries[1].id);
  assert.deepEqual(JSON.parse(io.raw!), { version: 1, entries });
  assert.deepEqual(openStore(io).getSnapshot(), { status: "ready", entries });
  assert.equal(io.writes, 2);
  assert.equal(io.contents.get(existingProductsKey), existingProductsRaw);
});

test("손상된 JSON과 미지원 버전, 잘못된 항목의 원문은 덮어쓰지 않는다", async () => {
  const entry = { ...selected, id: "same-id" };
  for (const raw of [
    "{",
    "",
    JSON.stringify({ version: 2, entries: [] }),
    JSON.stringify({ version: 1, entries: [{ ...entry, purchasedSizeLabel: "" }] }),
    JSON.stringify({ version: 1, entries: [{ ...entry, selection: null }] }),
    JSON.stringify({ version: 1, entries: [entry, entry] }),
  ]) {
    const io = memoryStorage(raw);
    const store = openStore(io);
    assert.deepEqual(store.getSnapshot(), { status: "blocked", reason: "invalid_data", entries: [] });
    assert.equal(await store.add(selected), "blocked");
    assert.equal(io.raw, raw);
    assert.equal(io.writes, 0);
  }
});

test("이미 읽은 이후 손상된 데이터는 저장 시 다시 검사하며 최근 정상 목록을 남긴다", async () => {
  const io = memoryStorage();
  const store = openStore(io);
  assert.equal(await store.add(selected), "saved");
  const { entries } = store.getSnapshot();
  io.contents.set(myFitStorageKey, "{");

  assert.equal(await store.add(unmatched), "blocked");
  assert.deepEqual(store.getSnapshot(), { status: "blocked", reason: "invalid_data", entries });
  assert.equal(io.raw, "{");
  assert.equal(io.writes, 1);
});

test("저장소 쓰기 실패 시 원문과 이전 목록이 보존되고 같은 입력으로 재시도할 수 있다", async () => {
  const io = memoryStorage();
  const store = openStore(io);
  assert.equal(await store.add(selected), "saved");
  const previous = store.getSnapshot();
  const raw = io.raw;
  const draft = { ...unmatched };

  io.failWrite = true;
  assert.equal(await store.add(draft), "write_failed");
  assert.deepEqual(store.getSnapshot(), previous);
  assert.deepEqual(draft, unmatched);
  assert.equal(io.raw, raw);
  assert.equal(io.writes, 1);

  io.failWrite = false;
  assert.equal(await store.add(draft), "saved");
  assert.equal(store.getSnapshot().entries.length, 2);
});

test("저장소 읽기 오류 및 잠금 미지원·실패 시 저장을 차단한다", async () => {
  const io = memoryStorage();
  const reader = openStore(io);
  io.failRead = true;
  assert.equal(await reader.add(unmatched), "blocked");
  assert.deepEqual(reader.getSnapshot(), { status: "blocked", reason: "read_failed", entries: [] });

  io.failRead = false;
  reader.reload();
  assert.deepEqual(reader.getSnapshot(), { status: "ready", entries: [] });
  const unsupported = createMyFitStore(() => io.storage, () => undefined);
  unsupported.subscribe(() => {});
  assert.equal(await unsupported.add(unmatched), "lock_unavailable");

  const rejected = openStore(io, {
    request() { return Promise.reject(new Error("SecurityError")); },
  });
  assert.equal(await rejected.add(unmatched), "lock_failed");
  assert.equal(io.writes, 0);
});

test("선택한 상품은 옵션·사이즈가 모두 같은 경우만 중복이며 미확정 일반 입력은 정규화한다", async () => {
  const io = memoryStorage();
  const store = openStore(io);
  assert.equal(await store.add(selected), "saved");
  assert.equal(await store.add({ ...selected, query: "데일리 티셔츠 블랙" }), "duplicate");
  assert.equal(await store.add({
    ...selected,
    purchasedSizeLabel: "L",
    selection: { ...selected.selection, sizeId: "demo-tee-black-l" },
  }), "saved");
  assert.equal(await store.add({ query: " Ｓhirt  a", purchasedSizeLabel: "m " }), "saved");
  assert.equal(await store.add({ query: "shirt A", purchasedSizeLabel: "M" }), "duplicate");
  assert.equal(await store.add({ query: "shirt A", purchasedSizeLabel: "L" }), "saved");
  assert.equal(await store.add({ query: "https://sample.example.invalid/item/A", purchasedSizeLabel: "M" }), "saved");
  assert.equal(await store.add({ query: "https://SAMPLE.example.invalid/item/A", purchasedSizeLabel: "M" }), "duplicate");
  assert.equal(await store.add({ query: "https://sample.example.invalid/item/a", purchasedSizeLabel: "M" }), "saved");
  assert.equal(io.writes, 6);
});

test("저장 직전에 검색어, 옵션과 구매 사이즈의 일치를 확인하고 정식 선택 필드만 저장한다", async () => {
  const io = memoryStorage();
  const store = openStore(io);
  assert.equal(await store.add({ ...selected, query: "라이트 재킷" }), "invalid_entry");
  assert.equal(await store.add({
    ...selected,
    selection: { ...selected.selection, variantId: "demo-tee-ivory" },
  }), "invalid_entry");
  assert.equal(await store.add({ ...selected, purchasedSizeLabel: "L" }), "invalid_entry");
  assert.equal(io.writes, 0);

  const decorated = {
    ...selected,
    verificationStatus: "verified",
    selection: { ...selected.selection, modelName: "임의 상품명", verificationStatus: "verified" },
  };
  assert.equal(await store.add(decorated), "saved");
  const [{ id, ...saved }] = store.getSnapshot().entries;
  assert.deepEqual(saved, selected);
  assert.deepEqual(JSON.parse(io.raw!), { version: 1, entries: [{ ...selected, id }] });
});

test("두 탭에서 동시에 등록해도 유실 없이 저장되고 뒤늦은 동일 요청은 중복으로 처리한다", async () => {
  const io = memoryStorage();
  const locks = mockLocks();
  const firstTab = openStore(io, locks);
  const secondTab = openStore(io, locks);

  const results = await Promise.all([firstTab.add(selected), secondTab.add(unmatched), firstTab.add(unmatched)]);
  assert.deepEqual(results, ["saved", "saved", "duplicate"]);
  const thirdTab = openStore(io, locks);
  assert.deepEqual(thirdTab.getSnapshot().entries.map((entry) => entry.query), [selected.query, unmatched.query]);
  assert.equal(new Set(thirdTab.getSnapshot().entries.map((entry) => entry.id)).size, 2);
  assert.equal(io.writes, 2);

  secondTab.reload();
  assert.deepEqual(secondTab.getSnapshot(), thirdTab.getSnapshot());
});
