import assert from "node:assert/strict";
import { test } from "node:test";
import { createMyFitDraft, searchMyFitCatalog, wardrobeSample } from "../my-fit/catalog";
import { createSearchInput, searchProducts } from "../product-search";
import { audiences, hasValidAttributes, pantsTypes } from "./attributes";
import { localOptions, sampleModels, sampleOptions, type PantsOption } from "./catalog";
import { initialFilters, matchPants, meetsLimits, type PantsResult } from "./search";

function searchFrom(reference: PantsOption) {
  const inputs = Object.fromEntries(Object.entries(reference.measurements).map(([key, value]) =>
    [key, createSearchInput(String(value), "cm")]
  ));
  const search = searchProducts(inputs, sampleOptions.filter((option) => option.modelKey !== reference.modelKey));
  assert.equal(search.status, "success");
  return search.results;
}

test("모든 대상과 바지 종류에 두 사이즈 이상이 있고 고유한 옵션으로 옷장에서 다시 찾는다", () => {
  assert.equal(new Set(sampleModels.map((model) => model.modelKey)).size, sampleModels.length);
  assert.equal(new Set(sampleOptions.map((option) => option.optionKey)).size, sampleOptions.length);
  for (const [audience, label] of Object.entries(audiences)) {
    for (const [pantsType, typeName] of Object.entries(pantsTypes)) {
      const model = sampleModels.find((model) => model.audience === audience && model.pantsType === pantsType);
      assert.ok(model && model.options.length >= 2);
      assert.ok(searchMyFitCatalog(label + " " + typeName).some((candidate) => candidate.variantId === model.modelKey));
    }
  }
  for (const option of sampleOptions) {
    assert.ok(Object.values(option.measurements).every((v) => Number.isFinite(v) && v > 0));
    const result = createMyFitDraft({ query: option.name, variantId: option.modelKey, sizeId: option.optionKey });
    assert.equal(result.ok, true);
    assert.equal(wardrobeSample(result.draft), option);
    assert.equal(wardrobeSample({ ...result.draft, purchasedSizeLabel: "other" }), undefined);
    assert.equal(wardrobeSample({ ...result.draft, selection: undefined }), undefined);
  }
});

test("기존 데일리 팬츠의 주소와 옵션 식별자를 유지하며 상의는 실측을 연결하지 않는다", () => {
  const pants = createMyFitDraft({
    query: "https://my-fit.example.invalid/products/daily-pants-navy",
    variantId: "demo-pants-navy", sizeId: "demo-pants-navy-30",
  });
  assert.equal(pants.ok, true);
  assert.equal(wardrobeSample(pants.draft)?.sizeLabel, "30");
  const tee = createMyFitDraft({ query: "루프웨어 데일리", variantId: "demo-tee-black", sizeId: "demo-tee-black-m" });
  assert.equal(tee.ok, true);
  assert.equal(wardrobeSample(tee.draft), undefined);
});

test("전체 예시에서 같은 모델은 한 번만 나오며 대상 필터에 따라 공용과 미분류를 분리한다", () => {
  for (const reference of sampleOptions) {
    const all = searchFrom(reference);
    const groups = matchPants(all, initialFilters);
    assert.equal(groups.length, sampleModels.length - 1);
    assert.equal(new Set(groups.map(({ product }) => product.modelKey)).size, groups.length);
    for (const audience of ["men", "women", "unisex"] as const) {
      const filtered = matchPants(all, { ...initialFilters, audience });
      assert.deepEqual(filtered, groups.filter(({ product }) =>
        product.audience === audience || product.audience === "unisex"
      ));
      assert.ok(filtered.some(({ product }) => product.audience === "unisex"));
    }
  }
});

test("여성 데님 27에서 슬랙스, 남성 치노 L에서 데님을 찾고 라벨이 다른 근접 옵션을 반환한다", () => {
  const cases = [
    ["sample-pants-7-27", "women", "slacks", "데일리 팬츠", "28"],
    ["sample-pants-15-l", "men", "denim", "Relaxed Straight Denim", "32"],
  ] as const;
  for (const [ref, audience, pantsType, name, size] of cases) {
    const reference = sampleOptions.find((option) => option.optionKey === ref);
    assert.ok(reference);
    const results = matchPants(searchFrom(reference), { audience, pantsType, closeOnly: true });
    assert.equal(results[0].product.name, name);
    assert.equal(results[0].product.sizeLabel, size);
    assert.ok(results.every((result) => result.product.pantsType === pantsType && meetsLimits(result)));
  }
});

test("허리와 총장 조건을 먼저 적용해 점수가 두 번째인 사이즈도 선택한다", () => {
  const [first, second] = sampleModels[0].options;
  const top: PantsResult = { product: first, score: 96, differences: { waist: -1.51, length: 0 } };
  const next: PantsResult = { product: second, score: 93, differences: { waist: 1.5, length: -3 } };
  const close = { ...initialFilters, closeOnly: true };
  assert.deepEqual(matchPants([top, next], initialFilters), [top]);
  assert.deepEqual(matchPants([top, next], close), [next]);
  assert.deepEqual(matchPants([{ ...next, differences: { waist: 0 } }], close), []);
  assert.deepEqual(matchPants([{ ...next, differences: { waist: 0, length: 3.01 } }], close), []);
  assert.deepEqual(matchPants([{ ...top, score: 93 }, next], initialFilters)[0].product, first);
});

test("같은 이름의 직접 등록과 예시가 섞여도 미분류를 임의로 공용 처리하거나 합치지 않는다", () => {
  const { id, name, brand, price, measurements } = sampleOptions[0];
  const legacy = { id, name, brand, price, measurements };
  const products = localOptions([legacy, { ...legacy, id: id + 1 }]);
  const results = [...products, sampleOptions[0]].map((product) => ({ product, score: 99, differences: {} }));
  assert.equal(matchPants(results, initialFilters).length, 3);
  assert.equal(matchPants(results, { ...initialFilters, audience: "men" }).length, 1);
  assert.equal(matchPants(results, { ...initialFilters, pantsType: "denim" }).length, 1);
  assert.equal(hasValidAttributes(legacy), true);
  for (const bad of [{ audience: "toString" }, { pantsType: "shirt" }, { sizeLabel: "　 " }, { sizeLabel: 27 }]) {
    assert.equal(hasValidAttributes(bad), false);
  }
});
