import assert from "node:assert/strict";
import { test } from "node:test";
import { convertMusinsaActualSize } from "./musinsa";

const syntheticOptions = {
  productId: "10000001",
  expectedResult: "SYNTHETIC_OK",
  provenance: "synthetic",
} as const;

function syntheticResponse(
  typeNumber: number,
  typeName: string,
  sizes: unknown[],
) {
  return {
    meta: { result: syntheticOptions.expectedResult },
    data: {
      typeNumber,
      typeName,
      description: "실제 상품과 무관한 합성 실측표",
      mobileImage: null,
      webImage: null,
      sizes,
    },
  };
}

const syntheticShirt = syntheticResponse(5, "반소매티셔츠", [
  {
    name: "M",
    sequence: 0,
    items: [
      { name: "총장", value: 68.5, sequence: 0, recommendSizeRange: "합성 범위" },
      { name: "어깨너비", value: "45", sequence: 1 },
      { name: "가슴단면", value: "51.5 cm", sequence: 2 },
    ],
  },
  {
    name: "L",
    sequence: 1,
    items: [{ name: "총장", value: 70, sequence: 0 }],
  },
]);

const syntheticPants = syntheticResponse(6, "바지", [
  {
    name: "030",
    sequence: 0,
    items: [
      { name: "허리단면", value: "40.5", sequence: 0 },
      { name: "허리둘레", value: 81, sequence: 1 },
      { name: "밑위", value: 28.5, sequence: 2 },
    ],
  },
]);

test("합성 상의의 상품과 복수 사이즈, 원본과 정규화 데이터를 분리한다", () => {
  const result = convertMusinsaActualSize(syntheticShirt, {
    ...syntheticOptions,
    declaredUnit: "cm",
  });

  assert.ok(result.ok);
  assert.equal(result.product.externalId, syntheticOptions.productId);
  assert.equal(result.product.category, "short_sleeve_tshirt");
  assert.deepEqual(result.product.sourceCategory, {
    typeNumber: 5,
    typeName: "반소매티셔츠",
  });
  assert.equal(result.product.source.provider, "musinsa");
  assert.equal(result.product.source.provenance, "synthetic");
  assert.equal(result.product.source.verificationStatus, "unverified");
  assert.equal(result.product.source.reusePermission, "unknown");
  assert.deepEqual(result.sizes.map((size) => size.label), ["M", "L"]);
  assert.deepEqual(result.sizes.map((size) => size.sequence), [0, 1]);
  assert.equal(result.sizes[0].measurementKind, "garment");
  assert.deepEqual(
    result.sizes[0].measurements.map((measurement) => ({
      key: measurement.key,
      rawLabel: measurement.rawLabel,
      rawValue: measurement.rawValue,
      rawUnit: measurement.rawUnit,
      normalizedCm: measurement.normalizedCm,
      sequence: measurement.sequence,
      status: measurement.status,
    })),
    [
      {
        key: "body_length",
        rawLabel: "총장",
        rawValue: 68.5,
        rawUnit: "cm",
        normalizedCm: 68.5,
        sequence: 0,
        status: "normalized",
      },
      {
        key: "shoulder_width",
        rawLabel: "어깨너비",
        rawValue: "45",
        rawUnit: "cm",
        normalizedCm: 45,
        sequence: 1,
        status: "normalized",
      },
      {
        key: "chest_flat_width",
        rawLabel: "가슴단면",
        rawValue: "51.5 cm",
        rawUnit: "cm",
        normalizedCm: 51.5,
        sequence: 2,
        status: "normalized",
      },
    ],
  );
  assert.equal(result.sizes[1].measurements[0].normalizedCm, 70);
});

test("합성 하의의 숫자 모양 사이즈와 허리 단면·둘레를 그대로 구분한다", () => {
  const result = convertMusinsaActualSize(syntheticPants, {
    ...syntheticOptions,
    declaredUnit: "cm",
  });

  assert.ok(result.ok);
  assert.equal(result.product.category, "pants");
  assert.equal(result.sizes[0].label, "030");
  assert.deepEqual(
    result.sizes[0].measurements.map(({ key, method, normalizedCm }) => ({
      key,
      method,
      normalizedCm,
    })),
    [
      { key: "waist_flat_width", method: "flat_width", normalizedCm: 40.5 },
      { key: "waist_circumference", method: "circumference", normalizedCm: 81 },
      { key: "rise", method: "linear_length", normalizedCm: 28.5 },
    ],
  );
});

test("단위를 추정하지 않고 명시된 inch 값을 cm로 환산한다", () => {
  const response = syntheticResponse(5, "반소매티셔츠", [
    {
      name: "M",
      items: [
        { name: "총장", value: 60 },
        { name: "가슴단면", value: "20 inch" },
      ],
    },
  ]);
  const result = convertMusinsaActualSize(response, syntheticOptions);

  assert.ok(result.ok);
  const [unlabelled, inches] = result.sizes[0].measurements;
  assert.equal(unlabelled.rawUnit, null);
  assert.equal(unlabelled.rawValue, 60);
  assert.equal(unlabelled.normalizedCm, null);
  assert.equal(unlabelled.status, "unknown_unit");
  assert.equal(inches.rawUnit, "inch");
  assert.equal(inches.rawValue, "20 inch");
  assert.equal(inches.normalizedCm, 50.8);
  assert.equal(inches.status, "normalized");

  const conflicting = convertMusinsaActualSize(response, {
    ...syntheticOptions,
    declaredUnit: "cm",
  });
  assert.ok(conflicting.ok);
  assert.equal(conflicting.sizes[0].measurements[1].normalizedCm, null);
  assert.equal(conflicting.sizes[0].measurements[1].rawUnit, "inch");
  assert.equal(conflicting.sizes[0].measurements[1].status, "unit_conflict");
});

test("상품 카테고리나 실측 항목을 매핑할 수 없으면 원문을 남긴다", () => {
  const sizes = [
    {
      name: "M",
      items: [
        { name: "총장", value: "60 cm" },
        { name: "새로운 측정 항목", value: "41 cm" },
      ],
    },
  ];

  const knownCategory = convertMusinsaActualSize(
    syntheticResponse(5, "반소매티셔츠", sizes),
    syntheticOptions,
  );
  assert.ok(knownCategory.ok);
  assert.equal(knownCategory.sizes[0].measurements[0].status, "normalized");
  const unknownItem = knownCategory.sizes[0].measurements[1];
  assert.equal(unknownItem.key, null);
  assert.equal(unknownItem.method, null);
  assert.equal(unknownItem.status, "unmapped");
  assert.equal(unknownItem.normalizedCm, null);
  assert.equal(unknownItem.rawLabel, "새로운 측정 항목");
  assert.equal(unknownItem.rawValue, "41 cm");

  const unknownCategory = convertMusinsaActualSize(
    syntheticResponse(9001, "합성 미지원 카테고리", sizes),
    syntheticOptions,
  );
  assert.ok(unknownCategory.ok);
  assert.equal(unknownCategory.product.category, null);
  assert.equal(unknownCategory.product.sourceCategory.typeNumber, 9001);
  const knownLabel = unknownCategory.sizes[0].measurements[0];
  assert.equal(knownLabel.status, "unmapped");
  assert.equal(knownLabel.key, null);
  assert.equal(knownLabel.normalizedCm, null);
});

test("누락·공란·비정상 값이 0이나 유효한 실측으로 바뀌지 않는다", () => {
  const missing = [{}, { value: null }, { value: "  " }];
  const invalid = [0, -1, NaN, Infinity, "0x10", "15–18", "12kg", {}];
  const result = convertMusinsaActualSize(
    syntheticResponse(6, "바지", [
      ...missing.map((cell, index) => ({
        name: `합성 누락 ${index}`,
        items: [{ name: "허리단면", ...cell }],
      })),
      ...invalid.map((value, index) => ({
        name: `합성 오류 ${index}`,
        items: [{ name: "허리단면", value }],
      })),
      { name: "실측 없음", items: [] },
    ]),
    { ...syntheticOptions, declaredUnit: "cm" },
  );

  assert.ok(result.ok);
  const measurements = result.sizes.flatMap((size) => size.measurements);
  assert.deepEqual(
    measurements.map(({ status }) => status),
    [
      ...missing.map(() => "missing"),
      ...invalid.map(() => "invalid_value"),
    ],
  );
  assert.ok(measurements.every((measurement) => measurement.normalizedCm === null));
  assert.equal(measurements[0].rawValue, null);
  assert.equal(measurements[2].rawValue, "  ");
  assert.equal(measurements[3].rawValue, 0);
  const unsupportedUnit = measurements.find((measurement) => measurement.rawValue === "12kg");
  assert.equal(unsupportedUnit?.rawUnit, null);
  assert.deepEqual(result.sizes.find((size) => size.label === "실측 없음")?.measurements, []);
});

test("필수 JSON 구조가 잘못되면 오류를 반환한다", () => {
  const malformed = [
    null,
    "not an object",
    { data: syntheticShirt.data },
    { meta: {}, data: syntheticShirt.data },
    { meta: syntheticShirt.meta, data: null },
    { ...syntheticShirt, data: { ...syntheticShirt.data, typeNumber: "5" } },
    { ...syntheticShirt, data: { ...syntheticShirt.data, typeName: "" } },
    { ...syntheticShirt, data: { ...syntheticShirt.data, sizes: {} } },
    syntheticResponse(5, "반소매티셔츠", [{ name: 100, items: [] }]),
    syntheticResponse(5, "반소매티셔츠", [{ name: "  ", items: [] }]),
    syntheticResponse(5, "반소매티셔츠", [{ name: "M" }]),
    syntheticResponse(5, "반소매티셔츠", [{ name: "M", sequence: -1, items: [] }]),
    syntheticResponse(5, "반소매티셔츠", [{ name: "M", items: [null] }]),
    syntheticResponse(5, "반소매티셔츠", [{ name: "M", items: [{ value: 45 }] }]),
  ];

  for (const response of malformed) {
    const result = convertMusinsaActualSize(response, syntheticOptions);
    assert.ok(!result.ok);
    assert.equal(result.error.code, "invalid_response");
    assert.ok(result.error.path.length > 0);
  }
});

test("예상한 선언값과 다른 meta.result는 실패로 남긴다", () => {
  const result = convertMusinsaActualSize(
    { meta: { result: false }, data: syntheticShirt.data },
    syntheticOptions,
  );
  assert.ok(!result.ok);
  assert.equal(result.error.code, "upstream_failure");
});

test("같은 사이즈의 중복을 Unicode와 대소문자·공백을 정리하여 검출한다", () => {
  const result = convertMusinsaActualSize(
    syntheticResponse(6, "바지", [
      { name: "M", sequence: 0, items: [] },
      { name: "  ｍ ", sequence: 1, items: [] },
    ]),
    syntheticOptions,
  );

  assert.ok(!result.ok);
  assert.equal(result.error.code, "duplicate_size");
});

test("같은 사이즈에서 동일 실측 항목을 두 번 연결하지 않는다", () => {
  const result = convertMusinsaActualSize(
    syntheticResponse(6, "바지", [
      {
        name: "30",
        items: [
          { name: "허리단면", value: 40 },
          { name: "허리 단면", value: 41 },
        ],
      },
    ]),
    syntheticOptions,
  );

  assert.ok(!result.ok);
  assert.equal(result.error.code, "duplicate_measurement");
});

test("recommendSizeRange 내용은 변환 결과에 영향을 주지 않는다", () => {
  const variant = syntheticResponse(5, "반소매티셔츠", [
    {
      name: "M",
      sequence: 0,
      items: [
        { name: "총장", value: 68.5, sequence: 0, recommendSizeRange: { dummy: [0, 999] } },
        { name: "어깨너비", value: "45", sequence: 1 },
        { name: "가슴단면", value: "51.5 cm", sequence: 2 },
      ],
    },
    syntheticShirt.data.sizes[1],
  ]);

  const baseline = convertMusinsaActualSize(syntheticShirt, syntheticOptions);
  assert.ok(baseline.ok);
  assert.deepEqual(convertMusinsaActualSize(variant, syntheticOptions), baseline);
});
