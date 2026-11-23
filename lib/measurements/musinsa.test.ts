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

test("카테고리 명칭의 공백과 유니코드 표기 차이를 허용한다", () => {
  const typeName = " 반소매　티셔츠 ".normalize("NFD");
  const response = syntheticResponse(5, typeName, syntheticShirt.data.sizes);
  const result = convertMusinsaActualSize(response, { ...syntheticOptions, declaredUnit: "cm" });

  assert.ok(result.ok);
  assert.equal(result.product.category, "short_sleeve_tshirt");
  assert.equal(result.product.sourceCategory.typeName, typeName);
  assert.equal(result.sizes[0].measurements[0].normalizedCm, 68.5);
});

test("확인된 카테고리 번호와 다른 확인된 명칭이 오면 오류를 반환한다", () => {
  for (const response of [
    syntheticResponse(5, " 바지 ", syntheticShirt.data.sizes),
    syntheticResponse(6, "반소매 티셔츠", syntheticPants.data.sizes),
  ]) {
    assert.deepEqual(convertMusinsaActualSize(response, syntheticOptions), {
      ok: false,
      error: { code: "category_mismatch", path: "data.typeName" },
    });
  }
});

test("번호나 명칭 한쪽만 일치하면 카테고리를 미확정 상태로 둔다", () => {
  const sizes = [{ name: "M", items: [{ name: "총장", value: "60 cm" }] }];
  for (const response of [
    syntheticResponse(5, "티셔츠", sizes),
    syntheticResponse(9001, "바지", sizes),
  ]) {
    const result = convertMusinsaActualSize(response, syntheticOptions);

    assert.ok(result.ok);
    assert.equal(result.product.category, null);
    assert.deepEqual(result.product.sourceCategory, {
      typeNumber: response.data.typeNumber,
      typeName: response.data.typeName,
    });
    const [measurement] = result.sizes[0].measurements;
    assert.equal(measurement.key, null);
    assert.equal(measurement.rawValue, "60 cm");
    assert.equal(measurement.normalizedCm, null);
    assert.equal(measurement.status, "unmapped");
    assert.equal(result.comparisonEligible, false);
  }
});

test("미매핑 라벨의 중복도 사이즈별로 검사한다", () => {
  const items = [
    { name: "추가 치수", value: "40 cm" },
    { name: "다른 치수", value: "41 cm" },
  ];
  const separateSizes = syntheticResponse(5, "반소매티셔츠", [
    { name: "M", items },
    { name: "L", items },
  ]);
  assert.ok(convertMusinsaActualSize(separateSizes, syntheticOptions).ok);

  for (const type of [{ number: 5, name: "반소매티셔츠" }, { number: 9001, name: "미지원" }]) {
    for (const label of ["추가 치수", " 추가치수 ".normalize("NFD")]) {
      const response = syntheticResponse(type.number, type.name, [
        { name: "M", items: [...items, { name: label, value: "42 cm" }] },
      ]);
      assert.deepEqual(convertMusinsaActualSize(response, syntheticOptions), {
        ok: false,
        error: { code: "duplicate_measurement", path: "data.sizes[0].items[2].name" },
      });
    }
  }
});

test("원본 라벨이 달라도 같은 측정 키에 매핑되는 중복은 계속 거부한다", () => {
  const response = syntheticResponse(6, "바지", [
    {
      name: "M",
      items: [
        { name: "인심", value: "72 cm" },
        { name: "인심길이", value: "74 cm" },
      ],
    },
  ]);
  assert.deepEqual(convertMusinsaActualSize(response, syntheticOptions), {
    ok: false,
    error: { code: "duplicate_measurement", path: "data.sizes[0].items[1].name" },
  });
});

test("검증 범위가 없어도 수치가 핏 비교 자격을 얻지 않는다", () => {
  const response = syntheticResponse(5, "반소매티셔츠", [
    {
      name: "M",
      items: [
        { name: "총장", value: 1_000_000 },
        { name: "가슴단면", value: 0.00001 },
      ],
    },
  ]);
  const result = convertMusinsaActualSize(response, { ...syntheticOptions, declaredUnit: "cm" });

  assert.ok(result.ok);
  assert.equal(result.product.source.verificationStatus, "unverified");
  assert.equal(result.comparisonEligible, false);
  assert.deepEqual(
    result.sizes[0].measurements.map(({ normalizedCm }) => normalizedCm),
    [1_000_000, 0.00001],
  );
});

test("제공된 범위를 cm로 환산한 값에 적용하고 경계값을 포함한다", () => {
  const response = syntheticResponse(5, "반소매티셔츠", [
    { name: "XS", items: [{ name: "총장", value: "0.00001 cm" }] },
    { name: "S", items: [{ name: "총장", value: "50 cm" }] },
    { name: "M", items: [{ name: "총장", value: "25 inch" }] },
    { name: "L", items: [{ name: "총장", value: "1000000 cm" }] },
  ]);
  const result = convertMusinsaActualSize(response, {
    ...syntheticOptions,
    measurementRanges: { short_sleeve_tshirt: { body_length: { minCm: 50, maxCm: 63.5 } } },
  });

  assert.ok(result.ok);
  assert.equal(result.comparisonEligible, false);
  assert.deepEqual(
    result.sizes.map(({ measurements: [{ status, normalizedCm }] }) => [status, normalizedCm]),
    [["out_of_range", null], ["normalized", 50], ["normalized", 63.5], ["out_of_range", null]],
  );
  assert.equal(result.sizes[3].measurements[0].rawValue, "1000000 cm");
});

test("유한한 양수의 순서가 올바른 범위만 허용한다", () => {
  for (const range of [
    { minCm: 70, maxCm: 50 },
    { minCm: 0, maxCm: 50 },
    { minCm: NaN, maxCm: 50 },
    { minCm: 1, maxCm: Infinity },
  ]) {
    assert.deepEqual(
      convertMusinsaActualSize(syntheticShirt, {
        ...syntheticOptions,
        measurementRanges: { short_sleeve_tshirt: { body_length: range } },
      }),
      { ok: false, error: { code: "invalid_options", path: "options.measurementRanges.short_sleeve_tshirt.body_length" } },
    );
  }
});

test("cm와 inch의 동등한 하한과 상한을 포함하고 바로 바깥 값은 제외한다", () => {
  const cases = [
    ["41.148 cm", "normalized", 41.148],
    ["16.2 inch", "normalized", 16.2 * 2.54],
    ["41.91 cm", "normalized", 41.91],
    ["16.5 inch", "normalized", 16.5 * 2.54],
    ["41.147999999999996 cm", "out_of_range", null],
    ["16.199999999999996 inch", "out_of_range", null],
    ["41.910000000000004 cm", "out_of_range", null],
    ["16.500000000000004 inch", "out_of_range", null],
  ] as const;
  const response = syntheticResponse(5, "반소매티셔츠", cases.map(([value], index) => ({
    name: String(index),
    items: [{ name: "총장", value }],
  })));
  const result = convertMusinsaActualSize(response, {
    ...syntheticOptions,
    measurementRanges: { short_sleeve_tshirt: { body_length: { minCm: 41.148, maxCm: 41.91 } } },
  });

  assert.ok(result.ok);
  assert.deepEqual(
    result.sizes.map(({ measurements: [{ rawValue, status, normalizedCm }] }) => (
      [rawValue, status, normalizedCm]
    )),
    cases,
  );
});

test("지수 표기의 숫자에도 inch와 cm의 포함 경계를 적용한다", () => {
  const value = 2.5e-7;
  const boundaryCm = 6.35e-7;
  const response = syntheticResponse(5, "반소매티셔츠", [
    { name: "M", items: [{ name: "총장", value }] },
  ]);
  const result = convertMusinsaActualSize(response, {
    ...syntheticOptions,
    declaredUnit: "inch",
    measurementRanges: {
      short_sleeve_tshirt: { body_length: { minCm: boundaryCm, maxCm: boundaryCm } },
    },
  });

  assert.ok(result.ok);
  const [measurement] = result.sizes[0].measurements;
  assert.equal(measurement.status, "normalized");
  assert.equal(measurement.rawValue, value);
  assert.equal(measurement.normalizedCm, value * 2.54);
});

test("카테고리별로 정의된 범위를 입력 카테고리에만 적용한다", () => {
  const options = {
    ...syntheticOptions,
    declaredUnit: "cm",
    measurementRanges: {
      short_sleeve_tshirt: { body_length: { minCm: 65, maxCm: 69 } },
      pants: {
        waist_flat_width: { minCm: 40, maxCm: 41 },
        rise: { minCm: 25, maxCm: 28 },
      },
    },
  } as const;
  const shirt = convertMusinsaActualSize(syntheticShirt, options);
  const pants = convertMusinsaActualSize(syntheticPants, options);

  assert.ok(shirt.ok);
  assert.ok(pants.ok);
  assert.equal(shirt.sizes[0].measurements[0].normalizedCm, 68.5);
  assert.equal(shirt.sizes[1].measurements[0].status, "out_of_range");
  assert.equal(pants.sizes[0].measurements[0].normalizedCm, 40.5);
  assert.equal(pants.sizes[0].measurements[1].normalizedCm, 81);
  assert.equal(pants.sizes[0].measurements[2].status, "out_of_range");
});

test("지원하지 않는 범위 설정은 현재 조회 카테고리와 무관하게 오류를 반환한다", () => {
  const range = { minCm: 40, maxCm: 80 };
  const validShirtRange = { body_length: range };
  const cases = [
    [{ short_sleeve_tshirt: { pants_length: range } }, "short_sleeve_tshirt.pants_length"],
    [{ short_sleeve_tshirt: validShirtRange, pants: { body_length: range } }, "pants.body_length"],
    [{ short_sleeve_tshirt: { ...validShirtRange, shoulder_length: range } }, "short_sleeve_tshirt.shoulder_length"],
    [{ short_sleeve_tshirt: validShirtRange, outerwear: {} }, "outerwear"],
  ] as const;

  for (const [measurementRanges, path] of cases) {
    assert.deepEqual(convertMusinsaActualSize(syntheticShirt, { ...syntheticOptions, measurementRanges }), {
      ok: false,
      error: { code: "unsupported_measurement_range", path: `options.measurementRanges.${path}` },
    });
  }
});

test("빈 사이즈 배열은 유효한 상품 메타데이터와 비교 불가 상태를 반환한다", () => {
  const result = convertMusinsaActualSize(syntheticResponse(6, "바지", []), syntheticOptions);

  assert.ok(result.ok);
  assert.equal(result.product.externalId, syntheticOptions.productId);
  assert.equal(result.product.category, "pants");
  assert.deepEqual(result.sizes, []);
  assert.equal(result.comparisonEligible, false);
});

test("출처 URL과 조회 시각은 호출자가 제공한 값만 기록한다", () => {
  const response = {
    ...syntheticShirt,
    data: {
      ...syntheticShirt.data,
      sourceUrl: "https://example.invalid/unconfirmed",
      retrievedAt: "2026-01-01T01:00:00Z",
    },
  };
  const missing = convertMusinsaActualSize(response, syntheticOptions);
  assert.ok(missing.ok);
  assert.equal(missing.product.source.url, null);
  assert.equal(missing.product.source.retrievedAt, null);

  const sourceUrl = "https://example.invalid/size-table";
  const retrievedAt = "2026-01-02T10:00:00+09:00";
  const supplied = convertMusinsaActualSize(response, { ...syntheticOptions, sourceUrl, retrievedAt });
  assert.ok(supplied.ok);
  assert.equal(supplied.product.source.url, sourceUrl);
  assert.equal(supplied.product.source.retrievedAt, retrievedAt);
  assert.equal(supplied.product.source.verificationStatus, "unverified");
  assert.equal(supplied.product.source.reusePermission, "unknown");
});

test("형식이 잘못된 출처 URL과 조회 시각을 거부한다", () => {
  for (const sourceUrl of ["/size-table", "ftp://example.invalid/table", "https://user@example.invalid/table"]) {
    assert.deepEqual(convertMusinsaActualSize(syntheticShirt, { ...syntheticOptions, sourceUrl }), {
      ok: false,
      error: { code: "invalid_options", path: "options.sourceUrl" },
    });
  }
  for (const retrievedAt of ["2026-02-30T10:00:00Z", "2026-01-02T10:00:00"]) {
    assert.deepEqual(convertMusinsaActualSize(syntheticShirt, { ...syntheticOptions, retrievedAt }), {
      ok: false,
      error: { code: "invalid_options", path: "options.retrievedAt" },
    });
  }
});
