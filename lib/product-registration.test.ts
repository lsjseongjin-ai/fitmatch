import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import * as productSearch from "./product-search";
import * as productStorage from "./product-storage";

type Control = { value: string; valueAsNumber: number; validity: { badInput: boolean } };
type NumberFields = { querySelectorAll: (selector: string) => Control[] };
type Subscribe = (listener: () => void) => () => void;
type Content = Element | Content[] | string | number | boolean | null | undefined;
type Element = {
  type: string;
  props: {
    children?: Content;
    href?: string;
    role?: string;
    "data-error-kind"?: string;
    placeholder?: string;
    value?: string;
    disabled?: boolean;
    ref?: { current: Control | NumberFields | null };
    onChange?: (event: { target: Control; currentTarget: Control }) => void;
    onInput?: (event: { currentTarget: Control }) => void;
    onClick?: () => void | Promise<void>;
  };
};

const jsx = (type: string, props: Element["props"]): Element => ({ type, props });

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

// Execute the actual page handlers against in-memory hooks, controls and storage.
// This does not model how a browser emits events or sanitizes number inputs.
const pageSource = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
const pageCode = ts.transpileModule(pageSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const loadPage = new Function("require", "exports", "window", "alert", pageCode);

const existingProduct = {
  id: 778,
  name: "기존 상품",
  brand: "기존 브랜드",
  price: -125,
  measurements: { waist: 40, hip: 52, thigh: 32, rise: 31, hem: 23, length: 104 },
};

function mountPage() {
  const state: unknown[] = [];
  const subscriptions = new Set<Subscribe>();
  const events: string[] = [];
  let priceValue = "";
  const priceControl: Control = {
    get value() { return priceValue; },
    set value(value) {
      priceValue = value;
      this.valueAsNumber = value === "" ? NaN : Number(value);
      this.validity.badInput = false;
    },
    valueAsNumber: NaN,
    validity: { badInput: false },
  };
  let slot = 0;
  let raw = JSON.stringify([existingProduct]);
  let writeFails = false;
  let lockWait: Promise<void> | undefined;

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
    useSyncExternalStore(subscribe: Subscribe, getSnapshot: () => unknown) {
      if (!subscriptions.has(subscribe)) {
        subscriptions.add(subscribe);
        subscribe(() => {});
      }
      return getSnapshot();
    },
  };

  const imports: Record<string, unknown> = {
    react,
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "next/link": { __esModule: true, default: "a" },
    "../lib/product-search": productSearch,
    "../lib/product-storage": productStorage,
  };
  const exports = {} as { default: () => Element };
  const localStorage = {
    getItem: () => raw,
    setItem(key: string, value: string) {
      assert.equal(key, "fitmatch-products");
      events.push("write");
      if (writeFails) throw new Error("실패한 저장");
      raw = value;
      events.push("saved");
    },
  };
  const locks: productStorage.ProductWriteLocks = {
    async request(name, options, save) {
      assert.equal(name, "fitmatch-products:write");
      assert.deepEqual(options, { mode: "exclusive" });
      try {
        if (lockWait) await lockWait;
        return save();
      } finally {
        events.push("released");
      }
    },
  };
  loadPage((module: string) => {
    assert.ok(module in imports, `예상한 페이지 의존성: ${module}`);
    return imports[module];
  }, exports, { localStorage, navigator: { locks } }, () => events.push("alert"));

  function render() {
    slot = 0;
    const tree = elements(exports.default());
    const price = tree.find(({ props }) => props.placeholder === "예: 59000");
    if (price?.props.ref) {
      price.props.ref.current = priceControl;
      const registrationGrid = tree.find((node) => node.type === "div" && node.props.ref && elements(node).includes(price));
      if (registrationGrid?.props.ref) {
        registrationGrid.props.ref.current = { querySelectorAll: () => [priceControl] };
      }
    }
    return tree;
  }

  function area(title: string) {
    return render().find((node) => node.type === "section" && text(node).includes(title));
  }

  function registrationFields() {
    return elements(area("상품 직접 등록")).filter(({ type }) => type === "input");
  }

  function searchInputs() {
    return elements(area(searchTitle)).filter(({ type }) => type === "input");
  }

  function button(label: string, title?: string) {
    const nodes = title ? elements(area(title)) : render();
    const match = nodes.find((node) => node.type === "button" && text(node) === label);
    assert.ok(match?.props.onClick);
    return { disabled: Boolean(match.props.disabled), invoke: match.props.onClick };
  }

  return {
    events,
    raw: () => raw,
    failWrites: () => { writeFails = true; },
    allowWrites: () => { writeFails = false; },
    holdLock() {
      let release = () => {};
      lockWait = new Promise<void>((resolve) => { release = resolve; });
      return () => {
        lockWait = undefined;
        release();
      };
    },
    button,
    links: () => render().filter(({ type }) => type === "a"),
    registrationValues: () => registrationFields().map(({ props }) => props.value),
    priceHasBadInput: () => priceControl.validity.badInput,
    searchValues: () => searchInputs().map(({ props }) => props.value),
    searchResults: () => text(area("비슷한 핏의 상품")),
    enterSearchValues(values: string[]) {
      for (const [index, value] of values.entries()) {
        const field = searchInputs()[index];
        assert.ok(field.props.onInput);
        field.props.onInput({ currentTarget: { value, valueAsNumber: Number(value), validity: { badInput: false } } });
      }
    },
    alerts(title: string) {
      return elements(area(title)).filter(({ props }) => props.role === "alert")
        .map((node) => ({ kind: node.props["data-error-kind"], message: text(node) }));
    },
    enterProduct(price: string, badInput = false) {
      const values = ["등록 브랜드", "등록 상품", price, "40.04", "52", "32", "31", "23", "104"];
      for (const [index, value] of values.entries()) {
        const field = registrationFields()[index];
        assert.ok(field.props.onChange);
        const next: Control = {
          value,
          valueAsNumber: value.trim() === "" ? NaN : Number(value),
          validity: { badInput: index === 2 && badInput },
        };
        const control = index === 2 ? Object.assign(priceControl, next) : next;
        field.props.onChange({ target: control, currentTarget: control });
      }
    },
    click(label: string, title?: string) {
      const control = button(label, title);
      assert.equal(control.disabled, false);
      return control.invoke();
    },
  };
}

const searchTitle = "기준 상품 사이즈 입력";
const registrationTitle = "상품 직접 등록";

test("홈에서 MY FIT 옷장으로 이동할 수 있다", () => {
  const page = mountPage();

  assert.ok(page.links().some((link) => link.props.href === "/my-fit" && text(link).includes("MY FIT")));
});

test("정상·0·소수 가격을 저장한 후에만 등록 성공을 알린다", async () => {
  for (const price of ["59000", "0", "49.125"]) {
    const page = mountPage();
    page.click("비슷한 사이즈 찾기");
    const searchAlerts = page.alerts(searchTitle);
    assert.equal(searchAlerts.length, 1);

    page.enterProduct(price);
    await page.click("상품 등록하기");
    const [existing, registered] = JSON.parse(page.raw());

    assert.deepEqual(existing, existingProduct);
    assert.equal(registered.price, Number(price));
    assert.equal(registered.measurements.waist, 40.04);
    assert.equal(typeof registered.id, "number");
    assert.deepEqual(page.events, ["write", "saved", "released", "alert"]);
    assert.deepEqual(page.alerts(searchTitle), searchAlerts);
    assert.deepEqual(page.alerts(registrationTitle), []);
    assert.ok(page.registrationValues().every((value) => value === ""));
  }
});

test("음수·비유한 수·빈 가격·불완전한 숫자는 등록 영역에서만 차단한다", async () => {
  const invalidPrices = [
    ["-1", false],
    ["NaN", false],
    ["Infinity", false],
    ["1e309", false],
    ["abc", false],
    ["", false],
    ["", true],
  ] as const;
  for (const [price, badInput] of invalidPrices) {
    const page = mountPage();
    page.enterProduct(price, badInput);
    const draft = page.registrationValues();
    await page.click("상품 등록하기");

    assert.deepEqual(page.events, []);
    assert.deepEqual(page.alerts(searchTitle), []);
    assert.equal(page.alerts(registrationTitle)[0]?.kind, "validation");
    assert.deepEqual(page.registrationValues(), draft);
    assert.equal(page.raw(), JSON.stringify([existingProduct]));
  }
});

test("검색을 초기화해도 등록 검증 오류와 등록 입력은 유지된다", async () => {
  const page = mountPage();
  page.enterProduct("-1");
  await page.click("상품 등록하기");
  const registrationAlerts = page.alerts(registrationTitle);
  const draft = page.registrationValues();
  assert.equal(registrationAlerts[0]?.kind, "validation");

  page.click("비슷한 사이즈 찾기");
  assert.equal(page.alerts(searchTitle).length, 1);
  page.click("초기화", searchTitle);

  assert.deepEqual(page.alerts(searchTitle), []);
  assert.deepEqual(page.alerts(registrationTitle), registrationAlerts);
  assert.deepEqual(page.registrationValues(), draft);
});

test("쓰기 실패의 오류와 입력을 보존하고 재시도 성공 후에만 초기화한다", async () => {
  const page = mountPage();
  page.click("비슷한 사이즈 찾기");
  const searchAlerts = page.alerts(searchTitle);
  page.enterProduct("0");
  const draft = page.registrationValues();
  page.failWrites();
  await page.click("상품 등록하기");

  assert.equal(page.alerts(registrationTitle)[0]?.kind, "storage");
  assert.deepEqual(page.alerts(searchTitle), searchAlerts);
  assert.deepEqual(page.events, ["write", "released"]);
  assert.deepEqual(page.registrationValues(), draft);
  assert.equal(page.raw(), JSON.stringify([existingProduct]));

  const writeError = page.alerts(registrationTitle);
  page.click("초기화", searchTitle);
  assert.deepEqual(page.alerts(searchTitle), []);
  assert.deepEqual(page.alerts(registrationTitle), writeError);
  page.click("비슷한 사이즈 찾기");

  page.allowWrites();
  await page.click("상품 등록하기");

  assert.deepEqual(page.events, ["write", "released", "write", "saved", "released", "alert"]);
  assert.deepEqual(page.alerts(registrationTitle), []);
  assert.deepEqual(page.alerts(searchTitle), searchAlerts);
  assert.ok(page.registrationValues().every((value) => value === ""));
});

test("등록 초기화는 검색 결과와 저장된 상품을 유지하며 재등록을 허용한다", async () => {
  const page = mountPage();
  page.enterProduct("15000");
  await page.click("상품 등록하기", registrationTitle);

  page.enterSearchValues(["40.04", "52", "32"]);
  page.click("비슷한 사이즈 찾기", searchTitle);
  const searchValues = page.searchValues();
  const results = page.searchResults();
  assert.match(results, /기존 상품/);
  assert.match(results, /등록 상품/);

  page.enterProduct("", true);
  await page.click("상품 등록하기", registrationTitle);
  assert.equal(page.alerts(registrationTitle)[0]?.kind, "validation");
  assert.equal(page.priceHasBadInput(), true);
  const raw = page.raw();
  const events = [...page.events];

  page.click("초기화", registrationTitle);

  assert.deepEqual(page.registrationValues(), Array<string>(9).fill(""));
  assert.deepEqual(page.alerts(registrationTitle), []);
  assert.equal(page.priceHasBadInput(), false);
  assert.deepEqual(page.searchValues(), searchValues);
  assert.equal(page.searchResults(), results);
  assert.equal(page.raw(), raw);
  assert.deepEqual(page.events, events);

  page.enterProduct("27000");
  await page.click("상품 등록하기", registrationTitle);

  const saved = JSON.parse(page.raw());
  assert.deepEqual(saved.slice(0, -1), JSON.parse(raw));
  assert.equal(saved.length, 3);
  assert.equal(saved[2].price, 27000);
  assert.deepEqual(page.events.slice(events.length), ["write", "saved", "released", "alert"]);
});

test("등록 초기화는 등록 저장 오류만 지우고 검색 오류와 검색 입력은 보존한다", async () => {
  const page = mountPage();
  page.enterSearchValues(["-1", "52", "32"]);
  page.click("비슷한 사이즈 찾기", searchTitle);
  const searchAlerts = page.alerts(searchTitle);
  const searchValues = page.searchValues();
  assert.equal(searchAlerts.length, 1);

  page.enterProduct("15000");
  page.failWrites();
  await page.click("상품 등록하기", registrationTitle);
  assert.equal(page.alerts(registrationTitle)[0]?.kind, "storage");
  const raw = page.raw();

  page.click("초기화", registrationTitle);

  assert.deepEqual(page.registrationValues(), Array<string>(9).fill(""));
  assert.deepEqual(page.alerts(registrationTitle), []);
  assert.deepEqual(page.alerts(searchTitle), searchAlerts);
  assert.deepEqual(page.searchValues(), searchValues);
  assert.equal(page.raw(), raw);
  assert.deepEqual(page.events, ["write", "released"]);
});

test("Web Locks 저장이 끝날 때까지 등록 초기화가 비활성화된다", async () => {
  const page = mountPage();
  page.enterProduct("15000");
  const pendingDraft = page.registrationValues();
  const raw = page.raw();
  const reset = page.button("초기화", registrationTitle);
  assert.equal(reset.disabled, false);

  const releaseLock = page.holdLock();
  const saving = page.click("상품 등록하기", registrationTitle);
  try {
    assert.equal(page.button("초기화", registrationTitle).disabled, true);
    assert.equal(page.button("초기화", searchTitle).disabled, false);
    reset.invoke();
    assert.deepEqual(page.registrationValues(), pendingDraft);
    assert.equal(page.raw(), raw);
    assert.deepEqual(page.events, []);
  } finally {
    releaseLock();
    await saving;
  }

  assert.equal(page.button("초기화", registrationTitle).disabled, false);
  assert.deepEqual(page.events, ["write", "saved", "released", "alert"]);
});
