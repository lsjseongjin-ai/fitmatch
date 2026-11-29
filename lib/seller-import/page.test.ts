import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import * as preview from "./preview";

type Content = Element | Content[] | string | number | boolean | null | undefined;
type FieldValue = { value: string; files?: File[] };
type Element = {
  type: string;
  props: {
    children?: Content;
    id?: string;
    href?: string;
    download?: string | boolean;
    name?: string;
    action?: unknown;
    ref?: { current: { value: string; focus: () => void; click: () => void } | null };
    "aria-labelledby"?: string;
    role?: string;
    disabled?: boolean;
    onChange?: (event: { target: FieldValue; currentTarget: FieldValue }) => void;
    onClick?: () => void;
    onSubmit?: (event: { preventDefault: () => void }) => void | Promise<void>;
  };
};

function jsx(type: string | ((props: Element["props"]) => Element), props: Element["props"]): Element {
  return typeof type === "function" ? type(props) : { type, props };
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

const filename = new URL("../../app/seller/import/page.tsx", import.meta.url);
const code = ts.transpileModule(readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const loadPage = new Function("require", "exports", "window", "fetch", "localStorage", "sessionStorage", "navigator", code);

function mountPage() {
  const state: unknown[] = [];
  let slot = 0;
  const effects: string[] = [];

  function deny(operation: string) {
    return () => {
      effects.push(operation);
      throw new Error(`Unexpected side effect: ${operation}`);
    };
  }

  const storage = { setItem: deny("storage.setItem"), removeItem: deny("storage.removeItem"), clear: deny("storage.clear") };
  const navigator = { sendBeacon: deny("navigator.sendBeacon") };
  const fetch = deny("fetch");
  const imports: Record<string, unknown> = {
    react: {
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
    },
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" },
    "next/link": { __esModule: true, default: "a" },
    "../../../lib/seller-import/preview": preview,
  };

  const exports = {} as { default: () => Element };
  loadPage((name: string) => {
    assert.ok(name in imports, `예상한 화면 모듈: ${name}`);
    return imports[name];
  }, exports, { localStorage: storage, sessionStorage: storage, fetch, navigator }, fetch, storage, storage, navigator);

  function render() {
    slot = 0;
    return exports.default();
  }

  function change(id: string, field: FieldValue) {
    const input = elements(render()).find(({ props }) => props.id === id);
    assert.ok(input?.props.onChange, id);
    input.props.onChange({ target: field, currentTarget: field });
  }

  async function submit() {
    const form = elements(render()).find((node) => node.type === "form");
    assert.ok(form?.props.onSubmit);
    assert.equal(form.props.action, undefined);
    assert.ok(elements(form).filter(({ type }) => type === "input").every(({ props }) => !props.name));
    const button = elements(form).find((node) => node.type === "button" && text(node).trim() === "미리보기");
    assert.ok(button);
    assert.ok(!button.props.disabled);
    let prevented = false;
    await form.props.onSubmit({ preventDefault: () => { prevented = true; } });
    assert.equal(prevented, true);
  }

  change("seller-import-seller", { value: "demo-seller-id" });
  change("seller-import-source", { value: "demo-export-id" });

  return {
    effects,
    render,
    submit,
    selectFile: (file: File) => change("seller-import-file", { value: file.name, files: [file] }),
    click(label: string) {
      const button = elements(render()).find(({ type, props }) => type === "button" && text(props.children) === label);
      assert.ok(button?.props.onClick, label);
      button.props.onClick();
    },
    content: () => text(render()),
    alerts: () => elements(render()).filter(({ props }) => props.role === "alert").map(text),
  };
}

const header = "product_id,brand,product_name,option_id,option_name,size,price";

function csv(rows: string[], name = "example.csv") {
  return new File([[header, ...rows].join("\r\n")], name, { type: "text/csv" });
}

test("판매자 CSV 파일의 상품과 옵션·사이즈를 미리 보고 저장이나 전송은 발생하지 않는다", async () => {
  const page = mountPage();
  page.selectFile(csv([
    'P-001, 예시 브랜드 ,"크롭, 재킷",COLOR-BLACK,블랙,S,010000.00',
    'P-001,예시 브랜드,"크롭, 재킷",COLOR-BLACK,블랙,M,11000',
    'P-001,예시 브랜드,"크롭, 재킷",COLOR-IVORY,아이보리,S,12000',
    'P-002,예시 브랜드,"크롭, 재킷",,,ONE,0',
  ]));
  await page.submit();

  const content = page.content();
  for (const value of ["example.csv", "demo-seller-id", "demo-export-id", "P-001", "P-002", "크롭, 재킷", "블랙", "아이보리", "ONE"]) {
    assert.ok(content.includes(value), value);
  }
  const nodes = elements(page.render());
  const candidates = nodes.find((node) => node.props["aria-labelledby"] === "seller-import-products");
  assert.match(text(candidates), /상품 2개 · 검토 가능 4행 · 오류 0행/);
  assert.equal(elements(candidates).filter(({ type }) => type === "table").length, 3);
  assert.ok(elements(candidates).some((node) => node.type === "td" && text(node) === "10000"));
  const rawRows = nodes.find(({ type }) => type === "details");
  assert.match(text(rawRows), /원본 행/);
  assert.match(text(rawRows), /010000\.00/);
  const buttons = nodes.filter(({ type }) => type === "button").map(text);
  assert.ok(buttons.every((label) => !/게시|등록하기|저장/.test(label)));
  assert.deepEqual(page.alerts(), []);
  assert.deepEqual(page.effects, []);
});

test("긴 소수 가격을 상품 후보에 정확히 표시하고 잘못된 가격은 원본과 행 오류에서 확인할 수 있다", async () => {
  const page = mountPage();
  const exactPrice = "1.00000000000000000001";
  const originalPrice = "01.0000000000000000000100";
  page.selectFile(csv([
    `P-001,예시 브랜드,정상 셔츠,,,S,${originalPrice}`,
    "P-001,예시 브랜드,정상 셔츠,,,M,12.3400",
    "P-001,예시 브랜드,정상 셔츠,,,L,Infinity",
  ]));
  await page.submit();

  const nodes = elements(page.render());
  const candidates = nodes.find(({ props }) => props["aria-labelledby"] === "seller-import-products");
  assert.match(text(candidates), /상품 1개 · 검토 가능 2행 · 오류 1행/);
  assert.deepEqual(elements(candidates).filter(({ type }) => type === "td").map(text), [
    "S", exactPrice, "2", "M", "12.34", "3",
  ]);
  const rawCells = elements(nodes.find(({ type }) => type === "details"))
    .filter(({ type }) => type === "td").map(text);
  assert.ok(rawCells.includes(originalPrice));
  assert.ok(rawCells.includes("Infinity"));
  const errors = nodes.find(({ props }) => props["aria-labelledby"] === "seller-import-row-issues");
  assert.match(text(errors), /4행.*가격/);
  assert.deepEqual(page.alerts(), []);
});

test("개별 행의 값을 확인하고 오류 파일을 고쳐 다시 미리 볼 수 있다", async () => {
  const page = mountPage();
  page.selectFile(csv([
    "OK-01,예시 브랜드,정상 티셔츠,BLACK,블랙,M,9900",
    "BAD-02,예시 브랜드,확인할 바지,,,,-40",
  ], "with-errors.csv"));
  await page.submit();

  assert.match(page.content(), /정상 티셔츠/);
  assert.match(page.content(), /행 오류/);
  assert.match(page.content(), /-40/);
  assert.match(page.content(), /사이즈/);
  assert.deepEqual(page.alerts(), []);

  const input = elements(page.render()).find(({ props }) => props.id === "seller-import-file");
  assert.ok(input?.props.ref);
  const fileInputActions: string[] = [];
  const fileInput = {
    value: "with-errors.csv",
    focus: () => { fileInputActions.push("focus"); },
    click: () => { fileInputActions.push("click"); },
  };
  input.props.ref.current = fileInput;
  page.click("파일 다시 선택");
  assert.equal(fileInput.value, "");
  assert.deepEqual(fileInputActions, ["focus", "click"]);
  assert.doesNotMatch(page.content(), /상품 후보|행 오류/);
  page.selectFile(csv(["RETRY-03,예시 브랜드,다시 입력한 재킷,,,L,15000"], "with-errors.csv"));
  await page.submit();

  assert.match(page.content(), /다시 입력한 재킷/);
  assert.doesNotMatch(page.content(), /정상 티셔츠|확인할 바지|-40/);
  assert.deepEqual(page.effects, []);
});

test("잘못된 CSV 문법은 파일 오류로 표시하고 이전 미리보기를 지운다", async () => {
  const page = mountPage();
  page.selectFile(csv(["OK-01,예시 브랜드,이전 상품,,,M,9900"]));
  await page.submit();
  assert.match(page.content(), /이전 상품/);

  page.selectFile(csv(['P-01,예시 브랜드,"닫히지 않은 상품명,,,M,10000'], "malformed.csv"));
  await page.submit();
  assert.match(page.alerts().join(" "), /파일 오류.*2행.*따옴표/);
  assert.doesNotMatch(page.content(), /이전 상품/);
  assert.deepEqual(page.effects, []);
});

test("UTF-8이 아닌 파일은 미리보기를 만들지 않고 인코딩 오류를 알린다", async () => {
  const page = mountPage();
  page.selectFile(new File([new Uint8Array([0xff, 0xfe, 0xff])], "invalid-encoding.csv", { type: "text/csv" }));
  await page.submit();

  assert.match(page.alerts().join(" "), /UTF-8/);
  assert.deepEqual(page.effects, []);
});

test("최대 크기를 초과한 파일은 내용을 읽기 전에 거부한다", async () => {
  const page = mountPage();
  let read = false;
  const file = new File([new Uint8Array(1024 * 1024 + 1)], "too-large.csv", { type: "text/csv" });
  file.arrayBuffer = async () => {
    read = true;
    throw new Error("Oversized file must not be read");
  };
  page.selectFile(file);
  await page.submit();

  assert.match(page.alerts().join(" "), /1\s*MiB/);
  assert.equal(read, false);
  assert.deepEqual(page.effects, []);
});

test("화면에서 제공하는 예시 파일은 표준 형식으로 미리 볼 수 있다", async () => {
  const page = mountPage();
  const sampleLink = elements(page.render()).find(({ type, props }) => type === "a" && props.href === "/fitmatch-seller-sample.csv");
  assert.ok(sampleLink);
  assert.notEqual(sampleLink.props.download, undefined);
  const sample = readFileSync(new URL("../../public/fitmatch-seller-sample.csv", import.meta.url), "utf8");
  page.selectFile(new File([sample], "fitmatch-seller-sample.csv", { type: "text/csv" }));
  await page.submit();

  assert.deepEqual(page.alerts(), []);
  assert.match(page.content(), /상품 [1-9]\d*개/);
  assert.doesNotMatch(page.content(), /행 오류/);
  assert.deepEqual(page.effects, []);
});
