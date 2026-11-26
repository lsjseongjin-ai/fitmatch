import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import type { ProductWriteLocks } from "../product-storage";
import * as catalog from "./catalog";
import * as storage from "./storage";

type Content = Element | Content[] | string | number | boolean | null | undefined;
type Change = { target: { value: string }; currentTarget: { value: string } };
type Submit = { preventDefault: () => void };
type Element = {
  type: string;
  props: {
    children?: Content;
    id?: string;
    name?: string;
    value?: string;
    checked?: boolean;
    disabled?: boolean;
    role?: string;
    onChange?: (event: Change) => void;
    onSubmit?: (event: Submit) => void | Promise<void>;
  };
};

function jsx(type: string, props: Element["props"]): Element {
  return { type, props };
}

function elements(content: Content): Element[] {
  if (Array.isArray(content)) return content.flatMap(elements);
  if (!content || typeof content !== "object") return [];
  return [content, ...elements(content.props.children)];
}

function text(content: Content): string {
  if (Array.isArray(content)) return content.map(text).join("");
  if (content && typeof content === "object") return text(content.props.children);
  return typeof content === "string" || typeof content === "number" ? String(content) : "";
}

// Exercise the real page handlers and domain modules with an in-memory DOM, hooks, locks, and storage.
const source = readFileSync(new URL("../../app/my-fit/page.tsx", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const loadPage = new Function("require", "exports", "window", javascript);
const legacyKey = "fitmatch-products";
const legacyRaw = "기존 홈 상품 원문";

function mountPage(records = new Map([[legacyKey, legacyRaw]])) {
  const state: unknown[] = [];
  const subscriptions = new Set<(listener: () => void) => () => void>();
  const writes: string[] = [];
  let slot = 0;
  let failedWrites = false;
  const react = {
    useState(initial: unknown) {
      const index = slot++;
      if (!(index in state)) state[index] = typeof initial === "function" ? initial() : initial;
      return [state[index], (value: unknown) => {
        state[index] = typeof value === "function" ? value(state[index]) : value;
      }];
    },
    useRef(initial: unknown) {
      const index = slot++;
      if (!(index in state)) state[index] = { current: initial };
      return state[index];
    },
    useEffect() {},
    useSyncExternalStore(subscribe: (listener: () => void) => () => void, getSnapshot: () => unknown) {
      if (!subscriptions.has(subscribe)) {
        subscriptions.add(subscribe);
        subscribe(() => {});
      }
      return getSnapshot();
    },
  };
  const imports: Record<string, unknown> = {
    react,
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" },
    "next/link": { __esModule: true, default: "a" },
    "../../lib/my-fit/catalog": catalog,
    "../../lib/my-fit/storage": storage,
  };
  const localStorage = {
    getItem: (key: string) => records.get(key) ?? null,
    setItem(key: string, raw: string) {
      assert.equal(key, storage.myFitStorageKey);
      if (failedWrites) throw new Error("Quota exceeded");
      records.set(key, raw);
      writes.push(key);
    },
  };
  const locks: ProductWriteLocks = {
    async request(_name, options, save) {
      assert.deepEqual(options, { mode: "exclusive" });
      return save();
    },
  };
  const exports = {} as { default: () => Element };
  loadPage((module: string) => {
    assert.ok(module in imports, `예상한 페이지 의존성: ${module}`);
    return imports[module];
  }, exports, { localStorage, navigator: { locks } });

  function render() {
    slot = 0;
    return exports.default();
  }

  const field = (id: string) => elements(render()).find(({ props }) => props.id === id);
  const choices = () => elements(render()).filter(({ props }) => props.name === "my-fit-candidate");
  const button = (label: string, tree = elements(render())) =>
    tree.find((node) => node.type === "button" && text(node).trim() === label);

  function change(control: Element | undefined, value: string) {
    assert.ok(control?.props.onChange);
    const state = { value };
    control.props.onChange({ target: state, currentTarget: state });
  }

  function submit(label: string) {
    const tree = elements(render());
    const submitButton = button(label, tree);
    assert.ok(submitButton);
    assert.ok(!submitButton.props.disabled);
    const form = tree.find((node) => node.type === "form" && elements(node).includes(submitButton));
    assert.ok(form?.props.onSubmit);
    return form.props.onSubmit({ preventDefault() {} });
  }

  return {
    records,
    writes,
    field,
    choices,
    button,
    submit,
    enter: (id: string, value: string) => change(field(id), value),
    choose: (value: string) => change(choices().find(({ props }) => props.value === value), value),
    content: () => text(render()),
    alerts: () => elements(render()).filter(({ props }) => props.role === "alert").map(text),
    failWrites: (fail: boolean) => { failedWrites = fail; },
  };
}

const queryInput = "my-fit-query";
const sizeInput = "my-fit-size";

test("형식이 잘못된 URL은 검색 실패와 구분하고 입력을 유지한다", async () => {
  const page = mountPage();
  page.enter(queryInput, "https://");
  await page.submit("검색");

  assert.match(page.alerts().join(" "), /올바른 상품 URL/);
  assert.equal(page.field(queryInput)?.props.value, "https://");
  assert.equal(page.field(sizeInput), undefined);
  assert.equal(page.button("옷장에 추가"), undefined);
  assert.equal(page.records.has(storage.myFitStorageKey), false);
});

test("검색으로 여러 합성 상품을 보여주고 명시적으로 선택한 상품과 사이즈만 저장한다", async () => {
  const page = mountPage();
  page.enter(queryInput, "루프웨어 데일리");
  await page.submit("검색");

  const candidates = page.choices().filter(({ props }) => props.value !== "manual");
  assert.ok(candidates.length > 1);
  assert.ok(candidates.every(({ props }) => !props.checked));
  assert.equal(page.button("옷장에 추가")?.props.disabled, true);
  assert.equal(page.records.has(storage.myFitStorageKey), false);

  page.choose("demo-tee-black");
  assert.equal(page.field(sizeInput)?.type, "select");
  page.enter(sizeInput, "demo-tee-black-m");
  await page.submit("옷장에 추가");

  const raw = page.records.get(storage.myFitStorageKey);
  assert.ok(raw);
  const stored = JSON.parse(raw);
  assert.equal(stored.version, 1);
  assert.equal(stored.entries.length, 1);
  assert.equal(stored.entries[0].selection.variantId, "demo-tee-black");
  assert.equal(stored.entries[0].selection.sizeId, "demo-tee-black-m");
  assert.equal(stored.entries[0].purchasedSizeLabel, "M");
  assert.match(page.content(), /사용자가 선택함/);
  assert.match(page.content(), /실측 미확보/);
  assert.doesNotMatch(page.content(), /FIT SCORE/);
  assert.equal(page.records.get(legacyKey), legacyRaw);
});

test("새 검색으로 이전 상품 선택이 풀리고, 찾지 못한 상품은 원문과 구매 사이즈만 복원한다", async () => {
  const page = mountPage();
  page.enter(queryInput, "루프웨어 데일리");
  await page.submit("검색");
  page.choose("demo-tee-black");
  page.enter(sizeInput, "demo-tee-black-m");

  const unmatchedQuery = "다시 찾을 수 없는 재킷";
  page.enter(queryInput, unmatchedQuery);
  await page.submit("검색");
  assert.equal(page.field(sizeInput)?.type, "input");
  assert.equal(page.field(sizeInput)?.props.value, "");
  page.enter(sizeInput, "95");
  await page.submit("옷장에 추가");

  const raw = page.records.get(storage.myFitStorageKey);
  assert.ok(raw);
  const [entry] = JSON.parse(raw).entries;
  assert.equal(entry.query, unmatchedQuery);
  assert.equal(entry.purchasedSizeLabel, "95");
  assert.equal(entry.selection, undefined);

  const reloaded = mountPage(page.records);
  assert.match(reloaded.content(), /다시 찾을 수 없는 재킷/);
  assert.match(reloaded.content(), /95/);
  assert.match(reloaded.content(), /상품 미확정/);
  assert.match(reloaded.content(), /실측 미확보/);
});

test("쓰기 실패 시 원래 입력을 보존하고 저장이 성공한 뒤에만 등록한다", async () => {
  const page = mountPage();
  const unknownUrl = "https://example.invalid/products/unknown";
  page.enter(queryInput, unknownUrl);
  await page.submit("검색");
  page.enter(sizeInput, "XL");
  page.failWrites(true);
  await page.submit("옷장에 추가");

  assert.equal(page.records.has(storage.myFitStorageKey), false);
  assert.deepEqual(page.writes, []);
  assert.equal(page.field(queryInput)?.props.value, unknownUrl);
  assert.equal(page.field(sizeInput)?.props.value, "XL");
  assert.ok(page.alerts().length > 0);
  assert.doesNotMatch(page.content(), /MY FIT 옷장에 추가했습니다/);

  page.failWrites(false);
  await page.submit("옷장에 추가");
  assert.deepEqual(page.writes, [storage.myFitStorageKey]);
  assert.match(page.content(), /상품 미확정/);
  assert.match(page.content(), /MY FIT 옷장에 추가했습니다/);
  assert.equal(page.records.get(legacyKey), legacyRaw);
});

test("손상된 MY FIT 원문을 그대로 보존하고 저장을 차단한다", async () => {
  const damagedRaw = '{"version":1,"entries":[';
  const page = mountPage(new Map([
    [legacyKey, legacyRaw],
    [storage.myFitStorageKey, damagedRaw],
  ]));

  page.enter(queryInput, "다시 찾을 수 없는 재킷");
  await page.submit("검색");
  page.enter(sizeInput, "L");
  assert.ok(page.alerts().length > 0);
  assert.equal(page.button("옷장에 추가")?.props.disabled, true);
  assert.equal(page.field(sizeInput)?.props.value, "L");
  assert.deepEqual(page.writes, []);
  assert.equal(page.records.get(storage.myFitStorageKey), damagedRaw);
  assert.equal(page.records.get(legacyKey), legacyRaw);
});
