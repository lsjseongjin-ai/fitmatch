import assert from "node:assert/strict";
import { test } from "node:test";
import { createMyFitDraft, isMyFitQueryValid, searchMyFitCatalog, wardrobeSample } from "./catalog";

const blackTeeUrl = "https://my-fit.example.invalid/products/daily-tee-black";

test("검색어로 합성 반소매 티셔츠, 바지, 재킷을 찾는다", () => {
  assert.deepEqual(searchMyFitCatalog("루프웨어 데일리").map(({ categoryLabel }) => categoryLabel), [
    "반소매 티셔츠", "반소매 티셔츠", "바지",
  ]);
  assert.deepEqual(searchMyFitCatalog("루프웨어 라이트 재킷").map(({ categoryLabel }) => categoryLabel), ["재킷"]);
});

test("동일한 합성 상품명에서도 색상과 사이즈를 사용자가 직접 선택한다", () => {
  const query = " 루프웨어·데일리 티셔츠 ";
  const candidates = searchMyFitCatalog(query);
  assert.deepEqual(candidates.map(({ variantId }) => variantId), ["demo-tee-black", "demo-tee-ivory"]);
  assert.deepEqual(createMyFitDraft({ query, purchasedSizeLabel: "M" }), {
    ok: true,
    draft: { query, purchasedSizeLabel: "M" },
  });

  assert.deepEqual(createMyFitDraft({ query, variantId: "demo-tee-ivory", sizeId: "demo-tee-ivory-m" }), {
    ok: true,
    draft: {
      query,
      purchasedSizeLabel: "M",
      selection: {
        variantId: "demo-tee-ivory",
        sizeId: "demo-tee-ivory-m",
        brand: "루프웨어",
        modelName: "데일리 티셔츠",
        variantLabel: "아이보리 · 2026",
      },
    },
  });
});

test("URL로 정확한 합성 후보를 찾고 다른 옵션이나 다른 주소와 혼동하지 않는다", () => {
  assert.deepEqual(searchMyFitCatalog(blackTeeUrl).map(({ variantId }) => variantId), ["demo-tee-black"]);
  assert.deepEqual(searchMyFitCatalog(`${blackTeeUrl}?color=ivory`), []);
  assert.deepEqual(searchMyFitCatalog("https://other.example.invalid/products/daily-tee-black"), []);
  assert.deepEqual(createMyFitDraft({ query: blackTeeUrl, variantId: "demo-tee-ivory", sizeId: "demo-tee-ivory-m" }), {
    ok: false,
    reason: "invalid_selection",
  });
  assert.ok(createMyFitDraft({ query: blackTeeUrl, variantId: "demo-tee-black", sizeId: "demo-tee-black-m" }).ok);
});

test("현재 검색 후보와 다른 상품 또는 선택한 옵션과 다른 구매 사이즈의 연결을 거부한다", () => {
  const query = "루프웨어 데일리 티셔츠";
  assert.deepEqual(createMyFitDraft({ query, variantId: "demo-jacket-sand", sizeId: "demo-jacket-sand-m" }), {
    ok: false,
    reason: "invalid_selection",
  });
  assert.deepEqual(createMyFitDraft({ query, variantId: "demo-tee-black", sizeId: "demo-tee-ivory-m" }), {
    ok: false,
    reason: "invalid_selection",
  });
  assert.deepEqual(createMyFitDraft({ query, variantId: "demo-tee-black", sizeId: "" }), {
    ok: false,
    reason: "invalid_size",
  });
});

test("후보가 없으면 검색어 또는 URL과 입력한 사이즈만 저장할 수 있다", () => {
  for (const query of ["  루프웨어 데일니 티셜츠  ", "https://other.example.invalid/items/42?size=2"]) {
    assert.equal(isMyFitQueryValid(query), true);
    assert.deepEqual(searchMyFitCatalog(query), []);
    const purchasedSizeLabel = " 32 × 30 ";
    assert.deepEqual(createMyFitDraft({ query, purchasedSizeLabel }), {
      ok: true,
      draft: { query, purchasedSizeLabel },
    });
  }
});

test("빈 입력과 웹 주소로 볼 수 없는 URL 입력은 거부한다", () => {
  for (const query of ["　", "https://", "file:///tmp/shop", "https://user:password@shop.example.invalid/"]) {
    assert.equal(isMyFitQueryValid(query), false);
    assert.deepEqual(createMyFitDraft({ query, purchasedSizeLabel: "M" }), { ok: false, reason: "invalid_query" });
  }
  assert.deepEqual(createMyFitDraft({ query: "루프웨어 데일리", purchasedSizeLabel: " " }), {
    ok: false,
    reason: "invalid_size",
  });
});

test("MY FIT에 저장된 기존 데일리 팬츠의 선택 정보와 구매 사이즈로만 예시 실측을 찾는다", () => {
  const entry = {
    id: "prior-v1-entry",
    query: "https://my-fit.example.invalid/products/daily-pants-navy",
    purchasedSizeLabel: "30",
    selection: {
      brand: "루프웨어",
      modelName: "데일리 팬츠",
      variantId: "demo-pants-navy",
      variantLabel: "네이비 · 2026",
      sizeId: "demo-pants-navy-30",
    },
  };
  assert.equal(wardrobeSample(entry)?.optionKey, "demo-pants-navy-30");
  assert.equal(wardrobeSample({ ...entry, query: "루프웨어 데일리" })?.optionKey, "demo-pants-navy-30");
  assert.equal(wardrobeSample({ ...entry, selection: undefined }), undefined);
  assert.equal(wardrobeSample({ ...entry, query: blackTeeUrl }), undefined);
  assert.equal(wardrobeSample({ ...entry, purchasedSizeLabel: "32" }), undefined);
  for (const mismatch of [
    { sizeId: "demo-pants-navy-32" },
    { variantId: "demo-tee-black" },
    { variantLabel: "블랙 · 2025" },
    { brand: "다른 브랜드" },
    { modelName: "다른 상품" },
  ]) {
    assert.equal(wardrobeSample({ ...entry, selection: { ...entry.selection, ...mismatch } }), undefined);
  }
});

test("코튼과 치노 검색 결과가 구분되며 기존 통합 분류로 저장한 선택도 찾을 수 있다", () => {
  const cotton = searchMyFitCatalog("코튼");
  const chino = searchMyFitCatalog("치노");
  assert.ok(cotton.length > 0 && chino.length > 0);
  assert.ok(chino.every((item) => !cotton.some(({ variantId }) => variantId === item.variantId)));
  const [candidate] = chino;
  const draft = createMyFitDraft({
    query: "치노", variantId: candidate.variantId, sizeId: candidate.sizes[0].id,
  });
  assert.ok(draft.ok);
  const previous = { ...draft.draft, query: "코튼·치노" };
  assert.equal(wardrobeSample(previous)?.optionKey, candidate.sizes[0].id);
});
