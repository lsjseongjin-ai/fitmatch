import assert from "node:assert/strict";
import { test } from "node:test";
import type { MeasurementValue } from "../measurements/model";
import { convertMusinsaActualSize } from "../measurements/musinsa";
import {
  measurementProtocolVersion,
  type Catalog,
  type CatalogIdentityRecord,
  type MeasurementSet,
  type ProductIdentityMatch,
  type ProductSelection,
  type ProductSource,
  type SellerListing,
  type WardrobeItem,
} from "./model";
import {
  getFitScoreMeasurements,
  validateProductIdentityMatch,
  validateSellerListing,
  validateWardrobeItem,
} from "./validation";

const pants: ProductSelection = {
  brandId: "brand-a",
  productId: "pants-a",
  variantId: "pants-a-navy-2026",
  sizeId: "pants-a-navy-2026-m",
};

const largePants: ProductSelection = {
  ...pants,
  sizeId: "pants-a-navy-2026-l",
};

const sameNamePants: ProductSelection = {
  ...pants,
  productId: "pants-b",
  variantId: "pants-b-navy-2026",
  sizeId: "pants-b-navy-2026-m",
};

const previousSeasonPants: ProductSelection = {
  ...pants,
  variantId: "pants-a-black-2025",
  sizeId: "pants-a-black-2025-m",
};

const shirt: ProductSelection = {
  brandId: "brand-a",
  productId: "shirt-a",
  variantId: "shirt-a-default",
  sizeId: "shirt-a-default-m",
};

const jacket: ProductSelection = {
  brandId: "brand-a",
  productId: "jacket-a",
  variantId: "jacket-a-default",
  sizeId: "jacket-a-default-m",
};

const permittedSourceFields = {
  provider: "합성 카탈로그",
  method: "manual",
  verificationStatus: "verified",
  permissions: { lookup: "allowed", store: "allowed", reuse: "allowed", display: "allowed" },
  checkedAt: "2026-11-26T05:20:00.000Z",
  permissionEvidence: "합성 데이터 사용 범위 확인",
} as const;

const externalSource = {
  ...permittedSourceFields,
  kind: "external_lookup",
  id: "source-external",
  method: "url",
  externalId: "listing-pants-a-navy-2026",
  url: "https://catalog.example.invalid/products/pants-a-navy-2026",
} as const satisfies ProductSource;

const sellerSource = {
  ...permittedSourceFields,
  kind: "seller_provided",
  id: "source-seller-a",
  sellerId: "seller-a",
} as const satisfies ProductSource;

const secondSellerSource = {
  ...sellerSource,
  id: "source-seller-b",
  sellerId: "seller-b",
} as const satisfies ProductSource;

const externalPantsIdentity: CatalogIdentityRecord = {
  id: "trusted-external-pants-m",
  sourceId: externalSource.id,
  selection: pants,
};

const externalLargePantsIdentity: CatalogIdentityRecord = {
  id: "trusted-external-pants-l",
  sourceId: externalSource.id,
  selection: largePants,
};

const sellerPantsIdentity: CatalogIdentityRecord = {
  id: "trusted-seller-pants-current",
  sourceId: sellerSource.id,
  selection: pants,
};

const sellerPreviousSeasonIdentity: CatalogIdentityRecord = {
  id: "trusted-seller-pants-previous",
  sourceId: sellerSource.id,
  selection: previousSeasonPants,
};

const sellerJacketIdentity: CatalogIdentityRecord = {
  id: "trusted-seller-jacket",
  sourceId: sellerSource.id,
  selection: jacket,
};

const trustedIdentityRecords = [
  externalPantsIdentity,
  externalLargePantsIdentity,
  sellerPantsIdentity,
  sellerPreviousSeasonIdentity,
  sellerJacketIdentity,
];

const catalog: Catalog = {
  brands: [
    { id: "brand-a", name: "합성 브랜드 A", verifiedAliases: ["브랜드 A"] },
    { id: "brand-b", name: "합성 브랜드 B", verifiedAliases: [] },
  ],
  products: [
    { id: pants.productId, brandId: pants.brandId, modelName: "데일리 팬츠", modelCode: "PT-A", category: "pants" },
    { id: sameNamePants.productId, brandId: pants.brandId, modelName: "데일리 팬츠", modelCode: "PT-B", category: "pants" },
    { id: shirt.productId, brandId: shirt.brandId, modelName: "데일리 티셔츠", category: "short_sleeve_tshirt" },
    { id: jacket.productId, brandId: jacket.brandId, modelName: "데일리 재킷", category: "jacket" },
  ],
  variants: [
    { id: pants.variantId, productId: pants.productId, color: "네이비", season: "2026", version: "2" },
    { id: sameNamePants.variantId, productId: sameNamePants.productId, color: "네이비", season: "2026" },
    { id: previousSeasonPants.variantId, productId: pants.productId, color: "검정", season: "2025", version: "1" },
    { id: shirt.variantId, productId: shirt.productId },
    { id: jacket.variantId, productId: jacket.productId },
  ],
  sizes: [
    { id: pants.sizeId, variantId: pants.variantId, label: "M" },
    { id: largePants.sizeId, variantId: largePants.variantId, label: "L" },
    { id: sameNamePants.sizeId, variantId: sameNamePants.variantId, label: "M" },
    { id: previousSeasonPants.sizeId, variantId: previousSeasonPants.variantId, label: "M" },
    { id: shirt.sizeId, variantId: shirt.variantId, label: "M" },
    { id: jacket.sizeId, variantId: jacket.variantId, label: "M" },
  ],
  sources: [externalSource, sellerSource, secondSellerSource],
  sellers: [{ id: "seller-a", name: "합성 판매자 A" }, { id: "seller-b", name: "합성 판매자 B" }],
  trustedIdentityRecords,
};

function verifiedEvidence(resolvedId: string, reference: string) {
  return { kind: "verified_identifier" as const, resolvedId, reference };
}

function confirmedMatch({ id, selection, sourceId }: CatalogIdentityRecord): ProductIdentityMatch {
  return {
    sourceId,
    selection,
    status: "confirmed",
    confirmation: "automatic",
    evidence: {
      brand: verifiedEvidence(selection.brandId, id),
      model: verifiedEvidence(selection.productId, id),
      variant: verifiedEvidence(selection.variantId, id),
      size: verifiedEvidence(selection.sizeId, id),
    },
  };
}

function measurement(
  key: NonNullable<MeasurementValue["key"]>,
  method: NonNullable<MeasurementValue["method"]>,
  normalizedCm: number,
): MeasurementValue {
  return {
    key,
    method,
    rawLabel: key,
    rawValue: normalizedCm,
    rawUnit: "cm",
    normalizedCm,
    sequence: null,
    status: "normalized",
  };
}

const waist = measurement("waist_flat_width", "flat_width", 40);
const pantsSet: MeasurementSet = {
  id: "measurements-pants-a-navy-m",
  productSizeId: pants.sizeId,
  category: "pants",
  protocolVersion: measurementProtocolVersion,
  measurementKind: "garment",
  verificationStatus: "verified",
  sourceId: sellerSource.id,
  identityMatch: confirmedMatch(sellerPantsIdentity),
  values: [waist],
};

const externalPantsSet: MeasurementSet = {
  ...pantsSet,
  sourceId: externalSource.id,
  identityMatch: confirmedMatch(externalPantsIdentity),
};

const wardrobeItem: WardrobeItem = {
  id: "wardrobe-1",
  ownerId: "user-1",
  input: { kind: "name", brand: "합성 브랜드 A", productName: "데일리 팬츠" },
  purchasedSizeLabel: "M",
};

test("상품명이나 URL과 구매 사이즈만 있는 옷장 항목을 등록할 수 있다", () => {
  assert.equal(validateWardrobeItem(catalog, wardrobeItem).ok, true);
  assert.equal(validateWardrobeItem(catalog, {
    ...wardrobeItem,
    input: { kind: "url", url: externalSource.url },
  }).ok, true);
  assert.equal(validateWardrobeItem(catalog, {
    ...wardrobeItem,
    identityMatch: confirmedMatch(externalPantsIdentity),
  }).ok, true);
  assert.equal(getFitScoreMeasurements(catalog, pants).ok, false);
});

test("옷장의 자동 확정 링크는 구매 사이즈와 입력한 이름 또는 URL에 일치해야 한다", () => {
  const item: WardrobeItem = {
    ...wardrobeItem,
    input: { kind: "url", url: externalSource.url },
    identityMatch: confirmedMatch(externalPantsIdentity),
  };
  assert.equal(validateWardrobeItem(catalog, item).ok, true);
  assert.equal(validateWardrobeItem(catalog, { ...item, purchasedSizeLabel: "L" }).ok, false);
  assert.equal(validateWardrobeItem(catalog, {
    ...item,
    input: { kind: "url", url: "https://catalog.example.invalid/products/pants-b-navy-2026" },
  }).ok, false);

  const aliasItem: WardrobeItem = {
    ...item,
    input: { kind: "name", brand: "브랜드 A", productName: "pt-a" },
  };
  assert.equal(validateWardrobeItem(catalog, aliasItem).ok, true);
  for (const [brand, productName] of [["합성 브랜드 B", "PT-A"], ["브랜드 A", "PT-B"]]) {
    assert.deepEqual(validateWardrobeItem(catalog, {
      ...aliasItem,
      input: { kind: "name", brand, productName },
    }), { ok: false, reason: "input_identity_mismatch" });
  }
});

test("카탈로그의 구매 사이즈 비교는 문자 폭과 공백 차이를 통일하고 서로 다른 라벨은 구분한다", () => {
  const item = { ...wardrobeItem, identityMatch: confirmedMatch(externalPantsIdentity) };
  const tallSizeCatalog = {
    ...catalog,
    sizes: catalog.sizes.map((size) => size.id === pants.sizeId ? { ...size, label: "M Tall" } : size),
  };

  assert.deepEqual(validateWardrobeItem(tallSizeCatalog, { ...item, purchasedSizeLabel: "　ｍ　 tall " }), { ok: true });
  for (const purchasedSizeLabel of ["MTall", "M-Tall", "L Tall"]) {
    assert.deepEqual(validateWardrobeItem(tallSizeCatalog, { ...item, purchasedSizeLabel }), {
      ok: false, reason: "purchase_size_mismatch",
    });
  }
});

test("브랜드·모델·색상 및 시즌 변형·사이즈의 증거가 모두 선택과 일치해야 한다", () => {
  const match = confirmedMatch(externalPantsIdentity);
  assert.equal(validateProductIdentityMatch(catalog, match).ok, true);

  const wrongEvidence = [
    ["brand", "brand-b"],
    ["model", sameNamePants.productId],
    ["variant", previousSeasonPants.variantId],
    ["size", largePants.sizeId],
  ] as const;
  for (const [axis, resolvedId] of wrongEvidence) {
    assert.deepEqual(validateProductIdentityMatch(catalog, {
      ...match,
      evidence: { ...match.evidence, [axis]: verifiedEvidence(resolvedId, externalPantsIdentity.id) },
    }), { ok: false, reason: "identity_conflict" }, axis);
  }
});

test("같은 이름·사이즈 라벨이나 중복 카탈로그 ID로는 자동 확정할 수 없다", () => {
  const match = confirmedMatch(externalPantsIdentity);
  assert.deepEqual(validateProductIdentityMatch(catalog, {
    ...match,
    evidence: {
      ...match.evidence,
      model: { kind: "name_similarity", resolvedId: pants.productId, reference: externalPantsIdentity.id },
    },
  }), { ok: false, reason: "insufficient_identity_evidence" });
  assert.equal(validateProductIdentityMatch(catalog, {
    ...match,
    evidence: { ...match.evidence, size: undefined },
  }).ok, false);

  for (const selection of [
    { ...pants, productId: "unknown-product" },
    { ...pants, variantId: sameNamePants.variantId, sizeId: sameNamePants.sizeId },
    { ...pants, sizeId: previousSeasonPants.sizeId },
  ]) {
    assert.deepEqual(validateProductIdentityMatch(catalog, confirmedMatch({
      ...externalPantsIdentity,
      selection,
    })), { ok: false, reason: "invalid_selection" });
  }

  const duplicateSizeId = { id: pants.sizeId, variantId: pants.variantId, label: "M" };
  assert.deepEqual(validateProductIdentityMatch({
    ...catalog,
    sizes: [...catalog.sizes, duplicateSizeId],
  }, match), { ok: false, reason: "invalid_selection" });
});

test("호출자가 네 항목의 증거를 직접 채워도 등록된 신뢰 기록 없이 확정할 수 없다", () => {
  const unsupportedClaim = confirmedMatch({ ...externalPantsIdentity, id: "caller-created-reference" });
  const unavailable = { ok: false, reason: "trusted_identity_unavailable" };
  assert.deepEqual(validateProductIdentityMatch(catalog, unsupportedClaim), unavailable);
  assert.deepEqual(validateWardrobeItem(catalog, { ...wardrobeItem, identityMatch: unsupportedClaim }), unavailable);
  assert.deepEqual(getFitScoreMeasurements(catalog, pants, {
    ...externalPantsSet,
    identityMatch: unsupportedClaim,
  }), unavailable);
});

test("신뢰 기록이 누락되거나 같은 기록 ID가 중복되면 자동 확정하지 않는다", () => {
  const match = confirmedMatch(externalPantsIdentity);
  const availableRecords = [
    undefined,
    [],
    [...trustedIdentityRecords, externalPantsIdentity],
  ];
  for (const records of availableRecords) {
    const catalogWithRecords = { ...catalog, trustedIdentityRecords: records };
    assert.deepEqual(validateProductIdentityMatch(catalogWithRecords, match), {
      ok: false,
      reason: "trusted_identity_unavailable",
    });
  }
});

test("신뢰 기록이 있더라도 다른 출처·모델·변형·사이즈에 재사용할 수 없다", () => {
  const mismatchedClaims = [
    { ...externalPantsIdentity, sourceId: sellerSource.id },
    { ...externalPantsIdentity, selection: sameNamePants },
    { ...sellerPreviousSeasonIdentity, selection: pants },
    { ...externalLargePantsIdentity, selection: pants },
  ];
  for (const claim of mismatchedClaims) {
    assert.deepEqual(validateProductIdentityMatch(catalog, confirmedMatch(claim)), {
      ok: false,
      reason: "identity_conflict",
    });
  }

  assert.deepEqual(getFitScoreMeasurements(catalog, pants, {
    ...externalPantsSet,
    identityMatch: confirmedMatch({ ...externalLargePantsIdentity, selection: pants }),
  }), { ok: false, reason: "identity_conflict" });
});

test("항목마다 다른 신뢰 기록을 참조해 조합할 수 없다", () => {
  const match = confirmedMatch(externalPantsIdentity);
  const mixedReference: ProductIdentityMatch = {
    ...match,
    evidence: {
      ...match.evidence,
      size: verifiedEvidence(pants.sizeId, externalLargePantsIdentity.id),
    },
  };
  assert.deepEqual(validateProductIdentityMatch(catalog, mixedReference), {
    ok: false,
    reason: "trusted_identity_unavailable",
  });
});

test("구매 사이즈의 사용자 확인은 옷장 연결에 쓰고 외부 실측 검증은 별도로 한다", () => {
  const match = confirmedMatch(externalPantsIdentity);
  const userMatch: ProductIdentityMatch = {
    ...match,
    confirmation: "user",
    evidence: {
      ...match.evidence,
      size: { kind: "user_confirmation", resolvedId: pants.sizeId, reference: "구매자가 선택한 M" },
    },
  };
  assert.equal(validateWardrobeItem(catalog, { ...wardrobeItem, identityMatch: userMatch }).ok, true);
  assert.deepEqual(validateProductIdentityMatch(catalog, userMatch), {
    ok: false,
    reason: "identity_unconfirmed",
  });
  assert.deepEqual(getFitScoreMeasurements(catalog, pants, {
    ...externalPantsSet,
    identityMatch: userMatch,
  }), { ok: false, reason: "identity_unconfirmed" });
  assert.deepEqual(getFitScoreMeasurements(catalog, pants, {
    ...externalPantsSet,
    identityMatch: { ...match, confirmation: "user" },
  }), { ok: false, reason: "identity_unconfirmed" });
});

test("같은 상품·변형·사이즈의 판매 정보는 판매자별로 구분한다", () => {
  const listing: SellerListing = {
    id: "listing-a",
    sellerId: sellerSource.sellerId,
    selection: pants,
    sourceId: sellerSource.id,
    price: { amount: 36000, currency: "KRW" },
    stock: 5,
    purchaseUrl: "https://seller-a.example.invalid/products/pants",
  };
  const secondListing: SellerListing = {
    ...listing,
    id: "listing-b",
    sellerId: secondSellerSource.sellerId,
    sourceId: secondSellerSource.id,
    price: { amount: 39000, currency: "KRW" },
    stock: null,
    purchaseUrl: "https://seller-b.example.invalid/products/pants",
  };
  assert.equal(validateSellerListing(catalog, listing).ok, true);
  assert.equal(validateSellerListing(catalog, secondListing).ok, true);
  assert.equal(validateSellerListing(catalog, { ...listing, sourceId: secondSellerSource.id }).ok, false);
  assert.equal(validateSellerListing(catalog, { ...listing, sourceId: externalSource.id }).ok, false);
});

test("검증된 의류 실측이어도 다른 모델·시즌·사이즈나 출처로 연결할 수 없다", () => {
  const gate = getFitScoreMeasurements(catalog, pants, pantsSet);
  assert.ok(gate.ok);
  assert.deepEqual(gate.values, [waist]);

  for (const otherSelection of [
    sameNamePants,
    previousSeasonPants,
    largePants,
  ]) {
    assert.equal(getFitScoreMeasurements(catalog, otherSelection, pantsSet).ok, false);
  }
  assert.equal(getFitScoreMeasurements(catalog, pants, {
    ...pantsSet,
    identityMatch: confirmedMatch(externalPantsIdentity),
  }).ok, false);
});

test("실측이 미확인 상태이거나 신체 치수이면 비교에 제공하지 않는다", () => {
  assert.equal(getFitScoreMeasurements(catalog, pants, { ...pantsSet, verificationStatus: "unverified" }).ok, false);
  assert.equal(getFitScoreMeasurements(catalog, pants, { ...pantsSet, verificationStatus: "rejected" }).ok, false);
  assert.equal(getFitScoreMeasurements(catalog, pants, { ...pantsSet, measurementKind: "body" }).ok, false);
  assert.equal(getFitScoreMeasurements(catalog, pants, {
    ...pantsSet,
    identityMatch: { ...pantsSet.identityMatch, status: "unconfirmed", confirmation: null },
  }).ok, false);
});

test("실측 출처의 재사용 승인과 검증은 서로 독립적인 비교 조건이다", () => {
  assert.equal(getFitScoreMeasurements(catalog, pants, externalPantsSet).ok, true);

  const unconfirmedSources: ProductSource[] = [
    { ...externalSource, verificationStatus: "unverified" },
    { ...externalSource, permissions: { ...externalSource.permissions, reuse: "unknown" } },
    { ...externalSource, permissions: { ...externalSource.permissions, reuse: "denied" } },
    { ...externalSource, permissionEvidence: " " },
    { ...externalSource, checkedAt: undefined },
    { ...externalSource, checkedAt: "2026-02-30T05:20:00.000Z" },
  ];
  for (const source of unconfirmedSources) {
    const amendedCatalog = { ...catalog, sources: [source, sellerSource, secondSellerSource] };
    assert.equal(getFitScoreMeasurements(amendedCatalog, pants, externalPantsSet).ok, false);
  }
});

test("부분 실측의 빈 값과 미지원 값은 유효한 실측으로 전달되지 않는다", () => {
  const missing: MeasurementValue = {
    ...measurement("pants_length", "linear_length", 100),
    rawValue: null,
    rawUnit: null,
    normalizedCm: null,
    status: "missing",
  };
  const unknownUnit: MeasurementValue = {
    ...measurement("hip_flat_width", "flat_width", 51),
    rawUnit: null,
    normalizedCm: null,
    status: "unknown_unit",
  };
  const unmapped: MeasurementValue = {
    ...unknownUnit,
    key: null,
    method: null,
    rawLabel: "미지원 측정 항목",
    status: "unmapped",
  };
  assert.equal(getFitScoreMeasurements(catalog, pants, { ...pantsSet, values: [] }).ok, false);
  assert.equal(getFitScoreMeasurements(catalog, pants, {
    ...pantsSet,
    values: [missing, unknownUnit, unmapped],
  }).ok, false);

  const gate = getFitScoreMeasurements(catalog, pants, {
    ...pantsSet,
    values: [waist, missing, unknownUnit, unmapped],
  });
  assert.ok(gate.ok);
  assert.deepEqual(gate.values, [waist]);
});

test("카테고리 규약에 어긋나거나 유효한 정규화 수치가 없는 실측은 차단한다", () => {
  assert.equal(getFitScoreMeasurements(catalog, pants, { ...pantsSet, category: "jacket" }).ok, false);
  assert.equal(getFitScoreMeasurements(catalog, pants, { ...pantsSet, protocolVersion: "garment-unknown" }).ok, false);
  const incompatible = [
    measurement("chest_flat_width", "flat_width", 55),
    { ...waist, method: "circumference" as const },
    { ...waist, normalizedCm: NaN },
    { ...waist, normalizedCm: 0 },
    { ...waist, rawValue: "미확인" },
    { ...waist, rawValue: "40 inch" },
    { ...waist, normalizedCm: 41 },
  ];
  for (const value of incompatible) {
    assert.equal(getFitScoreMeasurements(catalog, pants, { ...pantsSet, values: [value] }).ok, false);
  }
  assert.deepEqual(getFitScoreMeasurements(catalog, pants, {
    ...pantsSet,
    values: [waist, measurement("waist_flat_width", "flat_width", 41)],
  }), { ok: false, reason: "duplicate_measurement" });
});

test("반소매 티셔츠 변환 원문은 보존되고 검증 전에는 비교 대상이 아니다", () => {
  const marker = "SYNTHETIC_OK";
  const shirtSource = {
    ...externalSource,
    id: "source-external-shirt",
    externalId: "synthetic-shirt",
    url: "https://catalog.example.invalid/products/shirt",
  };
  const shirtIdentity: CatalogIdentityRecord = {
    id: "trusted-external-shirt",
    sourceId: shirtSource.id,
    selection: shirt,
  };
  const shirtCatalog: Catalog = {
    ...catalog,
    sources: [...catalog.sources, shirtSource],
    trustedIdentityRecords: [...trustedIdentityRecords, shirtIdentity],
  };
  const converted = convertMusinsaActualSize({
    meta: { result: marker },
    data: {
      typeNumber: 5,
      typeName: "반소매티셔츠",
      sizes: [{ name: "M", items: [{ name: "가슴단면", value: "20 inch" }] }],
    },
  }, {
    productId: shirtSource.externalId,
    expectedResult: marker,
    provenance: "synthetic",
  });
  assert.ok(converted.ok);
  assert.equal(converted.comparisonEligible, false);
  const shirtSet: MeasurementSet = {
    ...pantsSet,
    id: "shirt-measurement",
    productSizeId: shirt.sizeId,
    category: "short_sleeve_tshirt",
    verificationStatus: converted.product.source.verificationStatus,
    sourceId: shirtSource.id,
    identityMatch: confirmedMatch(shirtIdentity),
    values: converted.sizes[0].measurements,
  };
  assert.equal(getFitScoreMeasurements(shirtCatalog, shirt, shirtSet).ok, false);

  const gate = getFitScoreMeasurements(shirtCatalog, shirt, { ...shirtSet, verificationStatus: "verified" });
  assert.ok(gate.ok);
  assert.equal(gate.values[0].method, "flat_width");
  assert.equal(gate.values[0].rawValue, "20 inch");
  assert.equal(gate.values[0].rawUnit, "inch");
  assert.equal(gate.values[0].normalizedCm, 50.8);
});

test("아우터의 실측도 재킷 카테고리의 측정 규약으로 검증한다", () => {
  const chest = measurement("chest_flat_width", "flat_width", 58);
  const jacketSet: MeasurementSet = {
    ...pantsSet,
    id: "jacket-measurement",
    productSizeId: jacket.sizeId,
    category: "jacket",
    identityMatch: confirmedMatch(sellerJacketIdentity),
    values: [chest],
  };
  const gate = getFitScoreMeasurements(catalog, jacket, jacketSet);
  assert.ok(gate.ok);
  assert.deepEqual(gate.values, [chest]);
  assert.equal(getFitScoreMeasurements(catalog, jacket, { ...jacketSet, values: [waist] }).ok, false);
});
