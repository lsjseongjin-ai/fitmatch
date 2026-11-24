import assert from "node:assert/strict";
import { test } from "node:test";
import { hasSearchInputChanges, searchProducts } from "./product-search";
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

test("세 실측 항목으로 기존 점수와 순위를 재현하고 사용한 항목만 비교한다", () => {
  const search = searchProducts(threeMeasurements, "cm", products);
  assert.equal(search.status, "success");
  assert.deepEqual(search.measurementsCm, { waist: 40, hip: 52, thigh: 32 });
  assert.deepEqual(search.results.map(({ product, score }) => [product.id, score]), [
    [1, 100], [7, 93], [5, 91], [3, 84], [10, 83],
  ]);
  assert.deepEqual(search.results[0].differences, { waist: 0, hip: 0, thigh: 0 });
  assert.deepEqual(search.results[1].differences, { waist: 1, hip: 0, thigh: 0 });
});

test("여섯 실측 항목으로 기존 점수와 동점 순서를 재현한다", () => {
  const search = searchProducts(sixMeasurements, "cm", products);
  assert.equal(search.status, "success");
  assert.deepEqual(search.results.map(({ product, score }) => [product.id, score]), [
    [1, 100], [7, 94], [10, 84], [3, 83], [5, 83],
  ]);
  assert.deepEqual(search.results[0].differences, { waist: 0, hip: 0, thigh: 0, rise: 0, hem: 0, length: 0 });
});

test("유효한 항목이 충분해도 음수나 0인 입력이 하나라도 있으면 결과를 만들지 않는다", () => {
  for (const hem of ["-1", "0", "-0"]) {
    assert.deepEqual(searchProducts({ ...threeMeasurements, hem }, "cm", products), {
      status: "error",
      reason: "invalid_measurement",
    }, hem);
  }
});

test("일반 문자열, NaN, Infinity 및 숫자 변환 오버플로를 거부한다", () => {
  for (const length of ["invalid", "NaN", "Infinity", "-Infinity", "1e309"]) {
    assert.deepEqual(searchProducts({ ...threeMeasurements, length }, "cm", products), {
      status: "error",
      reason: "invalid_measurement",
    }, length);
  }
});

test("유효한 inch 입력은 cm로 환산하고 환산 결과가 유한하지 않으면 거부한다", () => {
  const inputs = { ...threeMeasurements, waist: "12.5", hip: "20", thigh: "10" };
  const search = searchProducts(inputs, "inch", products);
  assert.equal(search.status, "success");
  assert.equal(search.unit, "inch");
  assert.deepEqual(search.measurementsCm, { waist: 31.75, hip: 50.8, thigh: 25.4 });

  assert.deepEqual(searchProducts({ ...inputs, rise: "1e308" }, "inch", products), {
    status: "error",
    reason: "invalid_measurement",
  });
});

test("유효한 실측 항목이 두 개뿐이면 결과를 만들지 않는다", () => {
  assert.deepEqual(searchProducts({ ...threeMeasurements, thigh: "" }, "cm", products), {
    status: "error",
    reason: "insufficient_measurements",
  });
});

test("초안에서 기존 값을 편집하고 새 항목을 채워도 이전 비교 기준과 점수는 유지된다", () => {
  const draft = { ...threeMeasurements };
  const search = searchProducts(draft, "cm", products);
  assert.equal(search.status, "success");
  assert.equal(hasSearchInputChanges(search, { ...draft }, "cm"), false);

  draft.waist = "48";
  draft.hip = "";
  draft.rise = "30";

  assert.equal(hasSearchInputChanges(search, draft, "cm"), true);
  assert.deepEqual(search.inputs, threeMeasurements);
  assert.deepEqual(search.measurementsCm, { waist: 40, hip: 52, thigh: 32 });
  assert.deepEqual(search.results[0].differences, { waist: 0, hip: 0, thigh: 0 });
  assert.equal(search.results[0].score, 100);
});

test("정상 검색 후 실패한 재검색은 이전 상품 결과 대신 오류만 반환한다", () => {
  const previous = searchProducts(threeMeasurements, "cm", products);
  assert.equal(previous.status, "success");
  assert.equal(previous.results.length, products.length);

  const failed = searchProducts({ ...threeMeasurements, waist: "-1" }, "cm", products);
  assert.deepEqual(failed, { status: "error", reason: "invalid_measurement" });
});
