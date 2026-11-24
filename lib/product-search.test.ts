import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createSearchInput,
  formatSearchInput,
  hasSearchInputChanges,
  searchProducts,
  type SearchInputs,
  type SearchUnit,
} from "./product-search";
import type { MeasurementKey, Product } from "./product-storage";

// Subset of the original search catalogue with exact, partial and tied matches.
const products: readonly Product[] = [
  {
    id: 1, name: "Relaxed Straight Denim", brand: "FITMATCH LAB", price: 59000,
    measurements: { waist: 40, hip: 52, thigh: 32, rise: 31, hem: 23, length: 104 },
  },
  {
    id: 3, name: "Classic Straight Pants", brand: "FITMATCH LAB", price: 49000,
    measurements: { waist: 39, hip: 51, thigh: 31, rise: 32, hem: 22, length: 102 },
  },
  {
    id: 5, name: "Minimal Slacks", brand: "FITMATCH LAB", price: 65000,
    measurements: { waist: 40, hip: 53, thigh: 33, rise: 29, hem: 21, length: 103 },
  },
  {
    id: 7, name: "Basic Straight Denim", brand: "FITMATCH LAB", price: 55000,
    measurements: { waist: 41, hip: 52, thigh: 32, rise: 31, hem: 23, length: 103 },
  },
  {
    id: 10, name: "Semi Wide Trousers", brand: "FITMATCH LAB", price: 72000,
    measurements: { waist: 42, hip: 53, thigh: 32, rise: 30, hem: 24, length: 104 },
  },
];

const threeMeasurements: Readonly<Record<MeasurementKey, string>> = {
  waist: "40", hip: "52", thigh: "32", rise: "", hem: "", length: "",
};
const sixMeasurements = { ...threeMeasurements, rise: "31", hem: "23", length: "104" };

function createInputs(
  raw: Readonly<Record<MeasurementKey, string>>,
  unit: SearchUnit = "cm"
): SearchInputs {
  return Object.fromEntries(Object.entries(raw).flatMap(([key, value]) => {
    const input = createSearchInput(value, unit);
    return input === undefined ? [] : [[key, input]];
  }));
}

test("세 실측 항목으로 기존 점수와 순위를 재현하고 사용한 항목만 비교한다", () => {
  const search = searchProducts(createInputs(threeMeasurements), products);
  assert.equal(search.status, "success");
  assert.deepEqual(search.measurementsCm, { waist: 40, hip: 52, thigh: 32 });
  assert.deepEqual(search.results.map(({ product, score }) => [product.id, score]), [
    [1, 100], [7, 93], [5, 91], [3, 84], [10, 83],
  ]);
  assert.deepEqual(search.results[0].differences, { waist: 0, hip: 0, thigh: 0 });
  assert.deepEqual(search.results[1].differences, { waist: 1, hip: 0, thigh: 0 });
});

test("여섯 실측 항목으로 기존 점수와 동점 순서를 재현한다", () => {
  const search = searchProducts(createInputs(sixMeasurements), products);
  assert.equal(search.status, "success");
  assert.deepEqual(search.results.map(({ product, score }) => [product.id, score]), [
    [1, 100], [7, 94], [10, 84], [3, 83], [5, 83],
  ]);
  assert.deepEqual(search.results[0].differences, { waist: 0, hip: 0, thigh: 0, rise: 0, hem: 0, length: 0 });
});

test("유효한 항목이 충분해도 음수나 0인 입력이 하나라도 있으면 결과를 만들지 않는다", () => {
  for (const hem of ["-1", "0", "-0"]) {
    assert.deepEqual(searchProducts(createInputs({ ...threeMeasurements, hem }), products), {
      status: "error",
      reason: "invalid_measurement",
    }, hem);
  }
});

test("일반 문자열, NaN, Infinity 및 숫자 변환 오버플로를 거부한다", () => {
  for (const length of ["invalid", "NaN", "Infinity", "-Infinity", "1e309"]) {
    assert.deepEqual(searchProducts(createInputs({ ...threeMeasurements, length }), products), {
      status: "error",
      reason: "invalid_measurement",
    }, length);
  }
});

test("유효한 inch 입력은 cm로 환산하고 환산 결과가 유한하지 않으면 거부한다", () => {
  const inputs = { ...threeMeasurements, waist: "12.5", hip: "20", thigh: "10" };
  const search = searchProducts(createInputs(inputs, "inch"), products);
  assert.equal(search.status, "success");
  assert.equal(search.inputs.waist?.unit, "inch");
  assert.deepEqual(search.measurementsCm, { waist: 31.75, hip: 50.8, thigh: 25.4 });

  assert.deepEqual(searchProducts(createInputs({ ...inputs, rise: "1e308" }, "inch"), products), {
    status: "error",
    reason: "invalid_measurement",
  });
});

test("유효한 실측 항목이 두 개뿐이면 결과를 만들지 않는다", () => {
  assert.deepEqual(searchProducts(createInputs({ ...threeMeasurements, thigh: "" }), products), {
    status: "error",
    reason: "insufficient_measurements",
  });
});

test("초안에서 기존 값을 편집하고 새 항목을 채워도 이전 비교 기준과 점수는 유지된다", () => {
  const original = createInputs(threeMeasurements);
  const draft = { ...original };
  const search = searchProducts(draft, products);
  assert.equal(search.status, "success");
  assert.equal(hasSearchInputChanges(search, { ...draft }), false);

  draft.waist = createSearchInput("48", "cm");
  delete draft.hip;
  draft.rise = createSearchInput("30", "cm");

  assert.equal(hasSearchInputChanges(search, draft), true);
  assert.deepEqual(search.inputs, original);
  assert.deepEqual(search.measurementsCm, { waist: 40, hip: 52, thigh: 32 });
  assert.deepEqual(search.results[0].differences, { waist: 0, hip: 0, thigh: 0 });
  assert.equal(search.results[0].score, 100);
});

test("정상 검색 후 실패한 재검색은 이전 상품 결과 대신 오류만 반환한다", () => {
  const previous = searchProducts(createInputs(threeMeasurements), products);
  assert.equal(previous.status, "success");
  assert.equal(previous.results.length, products.length);

  const failed = searchProducts(createInputs({ ...threeMeasurements, waist: "-1" }), products);
  assert.deepEqual(failed, { status: "error", reason: "invalid_measurement" });
});

test("40.04 cm를 inch로 표시한 뒤 cm로 돌아와도 입력 원문과 기준값이 유지된다", () => {
  const input = createSearchInput("40.04", "cm");

  assert.equal(formatSearchInput(input, "inch"), "15.76");
  assert.equal(formatSearchInput(input, "cm"), "40.04");
  assert.deepEqual(input, { raw: "40.04", unit: "cm", valueCm: 40.04 });
});

test("단위를 100회 전환해도 검색 기준, 점수, 차이 및 순위가 유지된다", () => {
  const draft = createInputs({ ...threeMeasurements, waist: "40.04" });
  const original = searchProducts(draft, products);
  assert.equal(original.status, "success");
  assert.deepEqual(original.measurementsCm, { waist: 40.04, hip: 52, thigh: 32 });

  for (let count = 0; count < 100; count++) {
    const unit = count % 2 === 0 ? "inch" : "cm";
    const displayed = [draft.waist, draft.hip, draft.thigh].map((input) => formatSearchInput(input, unit));
    assert.deepEqual(displayed, unit === "inch" ? ["15.76", "20.47", "12.60"] : ["40.04", "52", "32"]);
    assert.equal(hasSearchInputChanges(original, draft), false);
    assert.deepEqual(searchProducts(draft, products), original);
  }
});

test("inch 원문을 cm로 표시한 뒤 돌아오면 소수 자릿수를 그대로 복원한다", () => {
  const input = createSearchInput("15.763250", "inch");

  assert.equal(formatSearchInput(input, "cm"), "40.0");
  assert.equal(formatSearchInput(input, "inch"), "15.763250");
  assert.equal(input?.valueCm, 40.038655);
});

test("다른 표시 단위에서 직접 편집한 실측만 새 기준값으로 갱신된다", () => {
  const draft = { ...createInputs({ ...threeMeasurements, waist: "40.04" }) };
  const original = searchProducts(draft, products);
  assert.equal(original.status, "success");
  assert.equal(formatSearchInput(draft.waist, "inch"), "15.76");
  assert.equal(formatSearchInput(draft.hip, "inch"), "20.47");

  draft.waist = createSearchInput("16.75", "inch");
  assert.equal(hasSearchInputChanges(original, draft), true);
  assert.equal(formatSearchInput(draft.waist, "cm"), "42.5");
  assert.equal(formatSearchInput(draft.waist, "inch"), "16.75");

  const edited = searchProducts(draft, products);
  assert.equal(edited.status, "success");
  assert.deepEqual(edited.measurementsCm, { waist: 42.545, hip: 52, thigh: 32 });
  assert.equal(edited.inputs.waist?.unit, "inch");
  assert.equal(edited.inputs.hip?.unit, "cm");
  assert.notDeepEqual(edited.results, original.results);
  assert.equal(original.measurementsCm.waist, 40.04);
});

test("빈 입력은 그대로 비우고 불완전하거나 잘못된 입력은 변환하지 않는다", () => {
  const blank = createSearchInput("", "cm");
  assert.equal(blank, undefined);
  assert.equal(formatSearchInput(blank, "inch"), "");

  for (const [raw, inputUnit] of [["-", "cm"], ["1e", "cm"], ["1e308", "inch"]] as const) {
    const invalid = createSearchInput(raw, inputUnit);
    const displayUnit = inputUnit === "cm" ? "inch" : "cm";
    assert.deepEqual(invalid, { raw, unit: inputUnit, valueCm: null });
    assert.equal(formatSearchInput(invalid, displayUnit), raw);
    assert.deepEqual(searchProducts({ ...createInputs(threeMeasurements), hem: invalid }, products), {
      status: "error",
      reason: "invalid_measurement",
    });
  }
});

test("표시 자릿수에서 0으로 반올림되는 양수는 변환 후에도 양수로 표시한다", () => {
  const small = createSearchInput("0.001", "cm");

  assert.ok(Number(formatSearchInput(small, "inch")) > 0);
  assert.equal(formatSearchInput(small, "cm"), "0.001");
  assert.equal(small?.valueCm, 0.001);
});

test("동일한 실측을 cm와 inch로 직접 입력해도 전체 검색 결과가 같다", () => {
  const cm = createInputs({ ...threeMeasurements, waist: "40.64", hip: "50.8", thigh: "30.48" });
  const inch = createInputs({ ...threeMeasurements, waist: "16", hip: "20", thigh: "12" }, "inch");
  const cmSearch = searchProducts(cm, products);
  const inchSearch = searchProducts(inch, products);

  assert.equal(cmSearch.status, "success");
  assert.equal(inchSearch.status, "success");
  assert.equal(hasSearchInputChanges(cmSearch, inch), false);
  assert.deepEqual(inchSearch.measurementsCm, cmSearch.measurementsCm);
  assert.deepEqual(inchSearch.results, cmSearch.results);
});
