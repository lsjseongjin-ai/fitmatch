import assert from "node:assert/strict";
import { test } from "node:test";
import { previewSellerCsv, sellerCsvHeaders, sellerCsvMaxRows } from "./preview";

const input = { sellerId: " shop-demo-1 ", sourceId: " csv-fixture ", fileName: "seller-preview.csv" };
const header = sellerCsvHeaders.join(",");

function readRows(...rows: string[]) {
  const preview = previewSellerCsv([header, ...rows].join("\n"), input);
  assert.ok(preview.ok);
  return preview;
}

test("같은 상품 안에서 옵션과 사이즈를 묶고 원본 및 확인되지 않은 출처를 보존한다", () => {
  const preview = previewSellerCsv([
    `\uFEFF${header}`,
    '001, 데모 브랜드 ,"가벼운 셔츠, 봄\n시즌",blue,파랑,S,12000.50',
    '001,데모 브랜드,"가벼운 셔츠, 봄\n시즌",blue,파랑,M,0',
    '001,데모 브랜드,"가벼운 셔츠, 봄\n시즌",white,흰색,S,12000',
    "002,다른 브랜드,재킷,,,ONE,30000",
  ].join("\n"), input);
  assert.ok(preview.ok);

  assert.deepEqual(preview.source, {
    sellerId: "shop-demo-1",
    sourceId: "csv-fixture",
    fileName: input.fileName,
    method: "csv",
    verificationStatus: "unverified",
    permissions: { lookup: "unknown", store: "unknown", reuse: "unknown", display: "unknown" },
  });
  assert.deepEqual(preview.rawHeader, { line: 1, fields: sellerCsvHeaders });
  assert.deepEqual(preview.rows[0], {
    raw: { line: 2, fields: ["001", " 데모 브랜드 ", "가벼운 셔츠, 봄\n시즌", "blue", "파랑", "S", "12000.50"] },
    normalized: {
      productId: "001", brand: "데모 브랜드", productName: "가벼운 셔츠, 봄\n시즌", optionId: "blue", optionName: "파랑", size: "S", price: "12000.5",
    },
    issues: [],
  });
  assert.deepEqual(preview.products, [{
    productId: "001",
    brand: "데모 브랜드",
    productName: "가벼운 셔츠, 봄\n시즌",
    options: [
      { optionId: "blue", optionName: "파랑", sizes: [{ size: "S", price: "12000.5", line: 2 }, { size: "M", price: "0", line: 4 }] },
      { optionId: "white", optionName: "흰색", sizes: [{ size: "S", price: "12000", line: 6 }] },
    ],
  }, {
    productId: "002",
    brand: "다른 브랜드",
    productName: "재킷",
    options: [{ optionId: null, optionName: null, sizes: [{ size: "ONE", price: "30000", line: 8 }] }],
  }]);
});

test("열 순서를 바꿔도 인식하고 상품명이 같은 다른 상품 ID를 합치지 않는다", () => {
  const preview = previewSellerCsv([
    "price,brand,size,product_name,option_name,option_id,product_id",
    "19000,같은 브랜드,L,같은 상품,봄용,spring,A-01",
    "20000,같은 브랜드,L,같은 상품,봄용,spring,a-01",
    "21000,같은 브랜드,L,같은 상품,봄용,other,A-01",
  ].join("\n"), input);
  assert.ok(preview.ok);
  assert.equal(preview.rawHeader.fields[0], "price");
  assert.deepEqual(preview.products.map(({ productId }) => productId), ["A-01", "a-01"]);
  assert.deepEqual(preview.products[0].options.map(({ optionId }) => optionId), ["spring", "other"]);
});

test("같은 상품 ID의 브랜드나 상품명이 충돌하면 가격 오류 여부와 관계없이 관련 행을 제외한다", () => {
  const preview = readRows(
    "shared,첫 브랜드,셔츠,,,L,10000",
    " shared ,다른 브랜드,셔츠,,,M,-5",
    "shared,첫 브랜드,아우터,,,XL,25000",
    "unrelated,첫 브랜드,셔츠,,,L,10000",
  );
  assert.deepEqual(preview.rows.map(({ issues }) => issues.map(({ code }) => code)), [
    ["product_id_conflict"], ["invalid_price", "product_id_conflict"], ["product_id_conflict"], [],
  ]);
  assert.equal(preview.rows[0].normalized?.productId, "shared");
  assert.equal(preview.rows[1].raw.fields[0], " shared ");
  assert.deepEqual(preview.products.map(({ productId }) => productId), ["unrelated"]);
});

test("옵션 ID 충돌과 동일 옵션의 중복 사이즈는 제외하며 정상 옵션과 사이즈는 유지한다", () => {
  const preview = readRows(
    "p1,브랜드,셔츠,opt,파랑,S,10000",
    "p1,브랜드,셔츠,opt,하양,M,10000",
    "p1,브랜드,셔츠,black,검정,M,11000",
    "p1,브랜드,셔츠,black,검정, M ,잘못됨",
    "p1,브랜드,셔츠,black,검정,L,12000",
    "p1,브랜드,셔츠,summer,검정,L,12000",
    "p2,브랜드,재킷,,,L,21000",
    "p2,브랜드,재킷,,,L,22000",
  );
  assert.deepEqual(preview.rows.map(({ issues }) => issues.map(({ code }) => code)), [
    ["option_id_conflict"], ["option_id_conflict"], ["duplicate_size"], ["invalid_price", "duplicate_size"], [], [],
    ["duplicate_size"], ["duplicate_size"],
  ]);
  assert.deepEqual(preview.products.map(({ productId, options }) => [productId, options.map(({ optionId, sizes }) => [optionId, sizes])]), [[
    "p1", [
      ["black", [{ size: "L", price: "12000", line: 6 }]],
      ["summer", [{ size: "L", price: "12000", line: 7 }]],
    ],
  ]]);
});

test("같은 옵션에서 대소문자·전각·공백 차이만 있는 사이즈를 중복으로 표시하고 원본은 보존한다", () => {
  const preview = readRows(
    "p1,브랜드,셔츠,black,검정,M,10000",
    "p1,브랜드,셔츠,black,검정,m,10000",
    "p1,브랜드,셔츠,black,검정,　ｍ　,10000",
    "p1,브랜드,셔츠,black,검정,M  Tall,10000",
    "p1,브랜드,셔츠,black,검정,ｍ　Ｔａｌｌ,10000",
    "p1,브랜드,셔츠,black,검정,L,12000",
    "p1,브랜드,셔츠,white,하양,ｍ,14000",
  );
  assert.deepEqual(preview.rows.map(({ issues }) => issues), [
    ...Array.from({ length: 5 }, () => [{ code: "duplicate_size", field: "size" }]), [], [],
  ]);
  assert.deepEqual(preview.rows.map(({ raw }) => raw.fields[5]), ["M", "m", "　ｍ　", "M  Tall", "ｍ　Ｔａｌｌ", "L", "ｍ"]);
  assert.deepEqual(preview.products[0].options.map(({ sizes }) => sizes.map(({ size }) => size)), [["L"], ["ｍ"]]);
});

test("실제로 다른 문자·숫자·구분자가 있는 사이즈는 같은 옵션 안에서도 구분한다", () => {
  const distinctSizes = ["M", "M Tall", "MTall", "M-Tall", "L", "XL", "030", "30", "32×30", "32×32"];
  const preview = readRows(...distinctSizes.map((size) => `p1,브랜드,바지,,,${size},10000`));

  assert.ok(preview.rows.every(({ issues }) => issues.length === 0));
  assert.deepEqual(preview.products[0].options[0].sizes.map(({ size }) => size), distinctSizes);
});

test("옵션이 있는 상품에 섞인 빈 옵션 행만 제외한다", () => {
  const preview = readRows(
    "p1,브랜드,셔츠,,,S,10000",
    "p1,브랜드,셔츠,black,검정,M,잘못됨",
    "p1,브랜드,셔츠,black,검정,L,10000",
    "p2,브랜드,바지,,,30,20000",
    "p2,브랜드,바지,,,32,20000",
    "p3,브랜드,모자,,,ONE,10000",
    "p3,브랜드,모자,black,검정,,",
  );
  assert.deepEqual(preview.rows.map(({ issues }) => issues.map(({ code }) => code)), [
    ["mixed_option_structure"], ["invalid_price"], [], [], [], ["mixed_option_structure"], ["required", "required"],
  ]);
  assert.deepEqual(preview.products.map(({ productId, options }) => [productId, options.map(({ optionId, sizes }) => [optionId, sizes.map(({ size }) => size)])]), [
    ["p1", [["black", ["L"]]]], ["p2", [[null, ["30", "32"]]]],
  ]);
});

test("누락된 정보, 빈 사이즈, 불완전한 옵션, 열 수 오류를 각 행에 보고한다", () => {
  const preview = readRows(
    ",,,opt,,,",
    "missing-option-id,브랜드,품목,,색,L,100",
    "missing-size,브랜드,품목,,,   ,100",
    "too,few",
    "extra-col,브랜드,품목,,,L,100,추가 값",
  );
  assert.deepEqual(preview.rows.map(({ raw, issues }) => ({ line: raw.line, issues })), [
    { line: 2, issues: [
      { code: "required", field: "product_id" }, { code: "required", field: "brand" }, { code: "required", field: "product_name" },
      { code: "required", field: "size" }, { code: "required", field: "price" }, { code: "incomplete_option", field: "option_name" },
    ] },
    { line: 3, issues: [{ code: "incomplete_option", field: "option_id" }] },
    { line: 4, issues: [{ code: "required", field: "size" }] },
    { line: 5, issues: [{ code: "column_count" }] },
    { line: 6, issues: [{ code: "column_count" }] },
  ]);
  assert.ok(preview.rows.every(({ normalized }) => normalized === null));
  assert.deepEqual(preview.products, []);
});

test("정해진 금액 범위와 십진수 형식을 확인하고 정상 행만 남긴다", () => {
  const invalid = ["-1", "-0", "NaN", "Infinity", "+1", "0xFF", "1e3", "12원", '"1,200"', ".5", "1.",
    "9".repeat(310), "9007199254740992", "9007199254740991.00000000000000000001"];
  const preview = readRows(
    ...invalid.map((price, index) => `bad-${index},가상 브랜드,상품,,,S,${price}`),
    "zero,가상 브랜드,상품,,,S,0.00",
    "integer,가상 브랜드,상품,,,S,0012345",
    "decimal,가상 브랜드,상품,,,S,12345.67",
    "max,가상 브랜드,상품,,,S,9007199254740991.000",
  );
  assert.ok(preview.rows.slice(0, invalid.length).every(({ issues }) => issues.length === 1 && issues[0].code === "invalid_price"));
  assert.deepEqual(preview.products.map(({ options }) => options[0].sizes[0].price), ["0", "12345", "12345.67", "9007199254740991"]);
});

test("긴 소수와 아주 작은 양수를 반올림 없이 미리 보고 가격 원문을 보존한다", () => {
  const longPrice = "1.00000000000000000001";
  const tinyPrice = `0.${"0".repeat(400)}1`;
  const rawPrices = [` 0${longPrice}00 `, tinyPrice, "9007199254740990.99999999999999999999"];
  const preview = readRows(...rawPrices.map((price, index) => `p${index},가상 브랜드,상품,,,S,${price}`));

  assert.deepEqual(preview.rows.map(({ raw }) => raw.fields[6]), rawPrices);
  assert.deepEqual(preview.products.map(({ options }) => options[0].sizes[0].price), [longPrice, tinyPrice, rawPrices[2]]);
});

test("손상된 CSV 문법과 지원하지 않는 헤더는 행 오류와 구분한다", () => {
  assert.deepEqual(previewSellerCsv(`${header}\n1,브랜드,상품,,,M,12000\n2,브랜드,"닫히지 않은 상품`, input), {
    ok: false, error: { code: "csv_syntax", line: 3, syntaxCode: "unclosed_quote" },
  });
  for (const badHeader of [header.replace("size", "brand"), header.replace(",size", ""), `${header},unknown`]) {
    assert.deepEqual(previewSellerCsv(`\n${badHeader}\n1,브랜드,상품,,,M,12000`, input), {
      ok: false, error: { code: "invalid_header", line: 2 },
    });
  }
  assert.deepEqual(previewSellerCsv("\uFEFF\r\n", input), { ok: false, error: { code: "empty_file" } });
  assert.deepEqual(previewSellerCsv(header, input), { ok: false, error: { code: "no_data_rows", line: 1 } });
  assert.deepEqual(previewSellerCsv(header, { ...input, sellerId: "  " }), { ok: false, error: { code: "invalid_context" } });
  assert.deepEqual(previewSellerCsv(header, { ...input, sourceId: "  " }), { ok: false, error: { code: "invalid_context" } });
});

test("최대 데이터 행까지 처리하고 초과하면 파일 오류로 표시한다", () => {
  const rows = Array.from({ length: sellerCsvMaxRows }, (_, index) => `${index},가상 브랜드,상품,,,S,100`);
  assert.equal(readRows(...rows).products.length, sellerCsvMaxRows);
  assert.deepEqual(previewSellerCsv([header, ...rows, "추가,가상 브랜드,상품,,,S,100"].join("\n"), input), {
    ok: false, error: { code: "row_limit", line: sellerCsvMaxRows + 2 },
  });
});
