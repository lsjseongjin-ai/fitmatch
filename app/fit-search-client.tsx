"use client";

import Link from "next/link";
import { profileSearchInputs, readFitProfile } from "../lib/fit-profile/profile";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  createSearchInput,
  formatMeasurementCm,
  formatSearchInput,
  hasSearchInputChanges,
  searchProducts,
  type SearchAttempt,
  type SearchInputs,
  type SearchUnit as Unit,
} from "../lib/product-search";
import {
  createProductStore,
  hasValidMeasurements,
  hasValidSizeLabels,
  isValidRegistrationPrice,
  productMeasurementKeys,
  type MeasurementKey,
} from "../lib/product-storage";
import { audiences, describePants, pantsTypes, type Audience, type PantsType } from "../lib/pants/attributes";
import { localOptions, sampleModels, sampleOptions, sellerModels, sellerOptions, type PantsOption } from "../lib/pants/catalog";
import { initialFilters, limitsCm, matchPants, meetsLimits, type PantsFilters } from "../lib/pants/search";
import { wardrobeSample } from "../lib/my-fit/catalog";
import { createMyFitStore, myFitStorageKey } from "../lib/my-fit/storage";

const searchErrors = {
  invalid_measurement: "올바른 사이즈를 입력해주세요.",
  insufficient_measurements: "최소 3개의 실측 사이즈를 입력해주세요.",
};

const productStorageErrors = {
  invalid_json: "저장된 상품 데이터를 읽을 수 없어 상품 등록이 차단되었습니다. 저장 원본은 보존됩니다.",
  invalid_products: "저장된 상품 데이터의 형식이 올바르지 않아 상품 등록이 차단되었습니다. 저장 원본은 보존됩니다.",
  read_failed: "브라우저 저장소를 읽을 수 없어 상품 등록이 차단되었습니다. 저장소 사용이 가능해진 뒤 새로고침해 주세요.",
};

const registrationSaveErrors = {
  write_failed: "상품을 저장하지 못했습니다. 브라우저 저장소를 확인한 뒤 다시 시도해주세요.",
  lock_unavailable: "이 브라우저 환경에서는 안전한 동시 저장을 지원하지 않아 상품을 등록할 수 없습니다.",
  lock_failed: "상품 저장 잠금을 얻지 못했습니다. 다시 시도해주세요.",
  id_unavailable: "새 상품 ID를 할당하지 못했습니다. 다시 시도해주세요.",
};

type RegistrationError = { kind: "validation" | "storage"; message: string };

const emptySize = {
  rowId: 0,
  sizeLabel: "",
  waist: "",
  hip: "",
  thigh: "",
  rise: "",
  hem: "",
  length: "",
};

const emptyRegistrationForm = {
  name: "",
  brand: "",
  price: "",
  audience: "" as Audience | "",
  pantsType: "" as PantsType | "",
  sizes: [emptySize],
};

const measurementFields: {
  key: MeasurementKey;
  label: string;
  description: string;
}[] = [
  { key: "waist", label: "허리 단면", description: "Waist" },
  { key: "hip", label: "엉덩이 단면", description: "Hip" },
  { key: "thigh", label: "허벅지 단면", description: "Thigh" },
  { key: "rise", label: "앞밑위", description: "Rise" },
  { key: "hem", label: "밑단 단면", description: "Hem" },
  { key: "length", label: "총장", description: "Length" },
];

function formatPrice(price: number) {
  return price.toLocaleString("ko-KR") + "원";
}

const inputClass = "min-w-0 w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 outline-none focus:border-black";
const fieldLabel = "mb-2 block text-sm font-semibold";
const chipClass = "rounded-full border border-gray-200 bg-white px-4 py-2 text-sm font-semibold transition hover:border-black aria-pressed:border-black aria-pressed:bg-black aria-pressed:text-white";

const quickStarts = [
  ["sample-pants-7-27", "여성 데님 27"],
  ["sample-pants-15-l", "남성 치노 L"],
  ["sample-pants-13-m", "공용 카고 M"],
] as const;

function displayDifference(cm: number, unit: Unit) {
  const diff = formatMeasurementCm(cm, unit);
  return Number(diff) === 0 ? "0" : cm > 0 ? "+" + diff : diff;
}

export default function FitSearch() {
  const [unit, setUnit] = useState<Unit>("cm");
  const [inputs, setInputs] = useState<SearchInputs>({});

  const searchFields = useRef<HTMLDivElement>(null);
  const [searchAttempt, setSearchAttempt] = useState<SearchAttempt<PantsOption> | null>(null);
  const [filters, setFilters] = useState<PantsFilters>(initialFilters);
  const [referenceKey, setReferenceKey] = useState("");
  const [profileFeedback, setProfileFeedback] = useState("");
  const resultsSection = useRef<HTMLElement>(null);
  const [myFit] = useState(() => createMyFitStore(() => window.localStorage, () => window.navigator.locks));
  const wardrobe = useSyncExternalStore(myFit.subscribe, myFit.getSnapshot, myFit.getServerSnapshot);
  useEffect(() => {
    // Next may retain the home page when visiting MY FIT and coming back.
    myFit.reload();
    function refresh(event: StorageEvent) {
      if (event.key === myFitStorageKey || event.key === null) myFit.reload();
    }
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [myFit]);

  const wardrobeChoices = wardrobe.entries.flatMap((entry) => {
    const option = wardrobeSample(entry);
    return option ? [option] : [];
  });
  const searchError = searchAttempt?.status === "error" ? searchErrors[searchAttempt.reason] : "";
  const [registrationError, setRegistrationError] = useState<RegistrationError | null>(null);
  const [isRegistering, setIsRegistering] = useState(false);
  const registrationPending = useRef(false);
  const registrationFields = useRef<HTMLDivElement>(null);
  const registrationPriceField = useRef<HTMLInputElement>(null);
  const [productStore] = useState(() => createProductStore(
    () => window.localStorage,
    () => window.navigator.locks
  ));
  const storageSnapshot = useSyncExternalStore(
    productStore.subscribe,
    productStore.getSnapshot,
    productStore.getServerSnapshot
  );
  const local = localOptions(storageSnapshot.products);
  const catalog: PantsOption[] = [...sampleOptions, ...sellerOptions, ...local];
  const selected = catalog.find((option) => option.optionKey === referenceKey);
  const successful = searchAttempt?.status === "success" ? searchAttempt : null;
  const hasKeyMeasurements = successful?.measurementsCm.waist !== undefined && successful.measurementsCm.length !== undefined;
  const matches = successful ? matchPants(successful.results, filters) : [];
  const changed = successful && hasSearchInputChanges(successful, inputs);
  const referenceModified = selected && productMeasurementKeys.some(
    (key) => inputs[key]?.valueCm !== selected.measurements[key]
  );

  const registrationIssue: RegistrationError | null = storageSnapshot.status === "blocked"
    ? { kind: "storage", message: productStorageErrors[storageSnapshot.reason] }
    : registrationError;

  const [newProduct, setNewProduct] = useState(emptyRegistrationForm);

  function changeSize(rowId: number, field: MeasurementKey | "sizeLabel", value: string) {
    setNewProduct((product) => ({
      ...product,
      sizes: product.sizes.map((size) => size.rowId === rowId ? { ...size, [field]: value } : size),
    }));
  }

  function addSize() {
    if (registrationPending.current) return;
    setNewProduct((product) => {
      const rowId = product.sizes[product.sizes.length - 1].rowId + 1;
      return { ...product, sizes: [...product.sizes, { ...emptySize, rowId }] };
    });
  }

  function removeSize(rowId: number) {
    if (registrationPending.current) return;
    setNewProduct((product) => ({
      ...product,
      sizes: product.sizes.filter((size) => size.rowId !== rowId),
    }));
  }

  function handleInputChange(key: MeasurementKey, value: string) {
    setInputs((previous) => ({
      ...previous,
      [key]: createSearchInput(value, unit),
    }));
  }

  async function handleAddProduct() {
    if (registrationPending.current) return;

    const priceField = registrationPriceField.current;
    const hasBadPriceInput = priceField?.validity.badInput;
    if (
      !newProduct.name.trim() ||
      !newProduct.brand.trim() ||
      (priceField?.value === "" && !hasBadPriceInput)
    ) {
      setRegistrationError({ kind: "validation", message: "상품명, 브랜드명, 가격을 입력해주세요." });
      return;
    }

    const price = priceField?.valueAsNumber;
    if (hasBadPriceInput || !isValidRegistrationPrice(price)) {
      setRegistrationError({ kind: "validation", message: "가격은 0 이상의 숫자로 입력해주세요." });
      return;
    }

    const sizes = newProduct.sizes.map((size) => ({
      sizeLabel: size.sizeLabel.trim(),
      measurements: {
        waist: Number(size.waist),
        hip: Number(size.hip),
        thigh: Number(size.thigh),
        rise: Number(size.rise),
        hem: Number(size.hem),
        length: Number(size.length),
      },
    }));
    if (!hasValidSizeLabels(sizes.map((size) => size.sizeLabel))) {
      setRegistrationError({ kind: "validation", message: "여러 사이즈를 등록할 때는 각 사이즈의 표기를 중복 없이 입력해 주세요." });
      return;
    }
    const invalidIndex = sizes.findIndex((size) => !hasValidMeasurements(size.measurements));
    if (invalidIndex !== -1) {
      const prefix = sizes.length > 1 ? `${invalidIndex + 1}번째 사이즈의 ` : "";
      setRegistrationError({ kind: "validation", message: prefix + "모든 실측값을 0보다 큰 숫자로 입력해 주세요." });
      return;
    }

    const [primary, ...additionalSizes] = sizes;
    registrationPending.current = true;
    setIsRegistering(true);
    setRegistrationError(null);
    try {
      const result = await productStore.addProduct({
        name: newProduct.name.trim(),
        brand: newProduct.brand.trim(),
        price,
        measurements: primary.measurements,
        ...(newProduct.audience && { audience: newProduct.audience }),
        ...(newProduct.pantsType && { pantsType: newProduct.pantsType }),
        ...(primary.sizeLabel && { sizeLabel: primary.sizeLabel }),
        ...(additionalSizes.length > 0 && { additionalSizes }),
      });
      if (result === "blocked") return;
      if (result === "invalid_product") {
        setRegistrationError({ kind: "validation", message: "저장할 상품 정보가 올바르지 않습니다. 입력값을 확인해주세요." });
        return;
      }
      if (result !== "saved") {
        setRegistrationError({ kind: "storage", message: registrationSaveErrors[result] });
        return;
      }

      setNewProduct(emptyRegistrationForm);
      alert("상품이 등록되었습니다!");
    } finally {
      registrationPending.current = false;
      setIsRegistering(false);
    }
  }

  function handleRegistrationReset() {
    if (registrationPending.current) return;

    registrationFields.current?.querySelectorAll<HTMLInputElement>('input[type="number"]').forEach((input) => {
      if (input.validity.badInput) input.value = "";
    });
    setNewProduct(emptyRegistrationForm);
    setRegistrationError(null);
  }

  function selectReference(key: string) {
    const option = catalog.find((item) => item.optionKey === key);
    handleReset();
    if (!option) return;
    setReferenceKey(key);
    setInputs(Object.fromEntries(productMeasurementKeys.map((field) =>
      [field, createSearchInput(String(option.measurements[field]), "cm")]
    )));
  }

  function loadFitProfile() {
    try {
      const profile = profileSearchInputs(readFitProfile(window.localStorage));
      if (!profile) { setProfileFeedback("저장된 기준 실측이 없습니다. 내 핏 프로필에 확인한 바지 실측을 3개 이상 저장해 주세요."); return; }
      handleReset();
      setInputs(profile);
      setProfileFeedback("내 핏을 불러왔습니다. 비슷한 사이즈 찾기를 눌러 주세요.");
    } catch { setProfileFeedback("브라우저에서 프로필을 읽을 수 없습니다."); }
  }

  function handleSearch() {
    // A number field can have an empty value while containing an incomplete number.
    const hasBadInput = Array.from(searchFields.current?.querySelectorAll("input") ?? [])
      .some((input) => input.validity.badInput);
    if (hasBadInput) {
      setSearchAttempt({ status: "error", reason: "invalid_measurement" });
      return;
    }

    const attempt = searchProducts(inputs, catalog.filter((option) => option.modelKey !== selected?.modelKey));
    setSearchAttempt(attempt);
    if (attempt.status === "success") {
      if (attempt.measurementsCm.waist === undefined || attempt.measurementsCm.length === undefined) {
        setFilters((previous) => ({ ...previous, closeOnly: false }));
      }
      if (typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(() => resultsSection.current?.scrollIntoView({ block: "start" }));
      }
    }
  }

  function handleReset() {
    setProfileFeedback("");
    searchFields.current?.querySelectorAll("input").forEach((input) => {
      if (input.validity.badInput) input.value = "";
    });
    setReferenceKey("");
    setFilters(initialFilters);
    setInputs({});
    setSearchAttempt(null);
  }

  return (
    <main lang="ko" className="min-h-screen bg-[#f8f8f8] text-black">
      {/* Header */}
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
          <Link href="/" className="text-2xl font-black tracking-tight">FITMATCH</Link>

          <nav className="hidden gap-8 text-sm font-medium md:flex">
            <a href="#search" className="hover:text-gray-500">
              사이즈 검색
            </a>
            <a href="#register" className="hover:text-gray-500">
              상품 등록
            </a>
            <Link href="/size-check" className="hover:text-gray-500">사이즈 확인</Link>
          </nav>

          <div className="flex items-center gap-3 sm:gap-5">
            <Link href="/my-fit" className="whitespace-nowrap text-sm font-semibold hover:text-gray-500">
              MY FIT
            </Link>
            <Link href="/shop-demo.html" className="rounded-full border border-black px-4 py-2 text-sm">사이즈 체험</Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="mx-auto max-w-7xl px-6 pb-12 pt-16">
        <div className="max-w-3xl">
          <p className="mb-4 text-sm font-semibold tracking-[0.2em] text-gray-500">
            FIND YOUR PERFECT FIT
          </p>

          <h2 className="text-4xl font-bold leading-tight tracking-tight md:text-6xl">
            잘 맞는 옷의 사이즈로
            <br />
            새로운 옷을 찾다.
          </h2>

          <p className="mt-6 max-w-xl text-lg leading-8 text-gray-500">
            잘 맞는 바지의 실측으로 다른 브랜드와 종류의 바지에서 비슷한 핏과 사이즈를 찾아보세요.
          </p>
          <Link href="/fit-search/server" className="mt-4 inline-block text-sm underline">서버 카탈로그로 검색하기 →</Link>
        </div>
      </section>

      {/* Input */}
      <section id="search" className="mx-auto max-w-7xl px-6">
        <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm md:p-10">
          <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-2xl font-bold">
                기준 상품 사이즈 입력
              </h3>

              <p className="mt-2 text-sm text-gray-500">
                평소 잘 맞는 바지를 선택하거나 실측을 직접 입력해 주세요.
              </p>
            </div>

            <div className="flex rounded-lg bg-gray-100 p-1">
              <button
                onClick={() => setUnit("cm")}
                aria-pressed={unit === "cm"}
                className={`rounded-md px-5 py-2 text-sm font-semibold ${
                  unit === "cm"
                    ? "bg-white shadow"
                    : "text-gray-500"
                }`}
              >
                CM
              </button>

              <button
                onClick={() => setUnit("inch")}
                aria-pressed={unit === "inch"}
                className={`rounded-md px-5 py-2 text-sm font-semibold ${
                  unit === "inch"
                    ? "bg-white shadow"
                    : "text-gray-500"
                }`}
              >
                INCH
              </button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" onClick={loadFitProfile} className={chipClass}>내 핏 불러오기</button>
            <Link href="/my-fit/profile" className="text-sm font-semibold underline">내 핏 프로필 관리</Link>
            <Link href="/my-fit/import" className="text-sm font-semibold underline">상품명 · URL · 사진 등록</Link>
          </div>
          {profileFeedback && <p role="status" className="mt-2 text-sm text-gray-600">{profileFeedback}</p>}
          <label htmlFor="reference" className="mt-6 mb-2 block text-sm font-semibold">기준 바지</label>
          <select id="reference" className={inputClass} value={referenceKey} onChange={(event) => selectReference(event.target.value)}>
            <option value="">직접 입력 또는 MY FIT·등록 상품·예시에서 선택</option>
            {wardrobeChoices.length > 0 && (
              <optgroup label="MY FIT · 예시 실측">
                {wardrobeChoices.map((option) => (
                  <option key={option.optionKey} value={option.optionKey}>{option.name} · {option.sizeLabel}</option>
                ))}
              </optgroup>
            )}
            {local.length > 0 && (
              <optgroup label="직접 등록">
                {local.map((option) => (
                  <option key={option.optionKey} value={option.optionKey}>
                    {option.brand} {option.name} · {option.sizeLabel ?? "표기 사이즈 미등록"}
                  </option>
                ))}
              </optgroup>
            )}
            {[...sampleModels, ...sellerModels].map((model) => (
              <optgroup key={model.modelKey} label={describePants(model) + " · " + model.name}>
                {model.options.filter((option) => !wardrobeChoices.some((item) => item.optionKey === option.optionKey)).map((option) => (
                  <option key={option.optionKey} value={option.optionKey}>
                    {describePants(model)} · {option.name} · {option.sizeLabel}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {wardrobe.status === "blocked" && (
            <p role="status" className="mt-2 text-sm text-amber-800">MY FIT 옷장을 읽지 못했어요. 직접 입력과 예시 검색은 사용할 수 있어요.</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs text-gray-500">예시로 시작</span>
            {quickStarts.map(([key, label]) => (
              <button key={key} aria-pressed={referenceKey === key} onClick={() => selectReference(key)}
                className="rounded-lg bg-gray-100 px-3 py-2 text-xs font-semibold text-black hover:bg-gray-200 aria-pressed:bg-black aria-pressed:text-white">
                {label}
              </button>
            ))}
          </div>
          {selected && (
            <p className="mt-3 text-sm text-black">
              {referenceModified
                ? "수정한 실측으로 검색해요. 기준 상품은 결과에서 제외돼요."
                : (selected.origin === "local" ? "등록한" : "예시") + " 실측을 불러왔어요. 수선했다면 총장을 수정하세요."}
            </p>
          )}
          <div ref={searchFields} className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {measurementFields.map((field) => (
              <div key={field.key}>
                <label htmlFor={"search-" + field.key} className="mb-2 block text-sm font-semibold">
                  {field.label}
                  <span className="ml-2 text-xs font-normal text-gray-400">
                    {field.description}
                  </span>
                </label>

                <div className="relative">
                  <input
                    type="number"
                    id={"search-" + field.key}
                    step="any"
                    min="0"
                    placeholder="사이즈 입력"
                    value={formatSearchInput(inputs[field.key], unit)}
                    onInput={(e) =>
                      handleInputChange(
                        field.key,
                        e.currentTarget.validity.badInput ? "" : e.currentTarget.value
                      )
                    }
                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-4 pr-12 text-lg outline-none transition focus:border-black focus:bg-white"
                  />

                  <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm text-gray-400">
                    {unit}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-6 rounded-xl bg-gray-50 p-4 text-sm leading-6 text-gray-500">
            <strong className="text-gray-700">
              측정 기준
            </strong>
            <br />
            바지를 평평하게 놓고 허리는 늘리지 않은 단면, 총장은 옆선 길이로 측정해 주세요.
            실측을 3개 이상 입력하면 검색할 수 있습니다.
          </div>

          {searchError && (
            <div role="alert" className="mt-4 rounded-lg bg-red-50 p-4 text-sm text-red-600">
              {searchError}
            </div>
          )}

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <button
              onClick={handleSearch}
              className="flex-1 rounded-xl bg-black py-4 font-semibold text-white transition hover:bg-gray-800"
            >
              비슷한 사이즈 찾기
            </button>

            <button
              onClick={handleReset}
              className="rounded-xl border border-gray-200 px-8 py-4 font-semibold transition hover:bg-gray-100"
            >
              초기화
            </button>
          </div>
        </div>
      </section>
      {successful && (
        <section ref={resultsSection} className="mx-auto max-w-7xl px-6 pt-12" aria-labelledby="results-title">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h3 className="text-2xl font-bold tracking-tight" id="results-title">
              비슷한 핏의 상품 <span aria-live="polite" className="text-black">{matches.length}개</span>
            </h3>
            <button className="text-sm font-medium underline underline-offset-4" onClick={() => setFilters(initialFilters)}>
              필터 초기화
            </button>
          </div>
          <p className="mt-2 text-sm text-gray-600">
            마지막 검색 기준 · 실측 {Object.keys(successful.measurementsCm).length}개 비교 · 상품별로 가장 가까운 사이즈 하나를 추천합니다.
          </p>
          {changed && <p role="status" className="mt-2 font-semibold text-amber-800">변경한 입력값을 적용하려면 다시 검색해 주세요.</p>}
          <div className="mt-5 space-y-4 rounded-2xl border border-gray-200 bg-white p-5">
            <div role="group" aria-label="상품 대상" className="flex flex-wrap items-center gap-2">
              <span className="w-10 text-sm font-semibold">대상</span>
              {(["all", "women", "men", "unisex"] as const).map((value) => (
                <button key={value} className={chipClass} aria-pressed={filters.audience === value}
                  onClick={() => setFilters({ ...filters, audience: value })}>
                  {value === "all" ? "전체" : audiences[value]}
                </button>
              ))}
                <span className="text-xs text-gray-500">여성·남성 선택 시 공용 포함</span>
            </div>
            <div role="group" aria-label="바지 종류" className="flex flex-wrap items-center gap-2">
              <span className="w-10 text-sm font-semibold">종류</span>
              {(["all", "denim", "slacks", "cotton", "chino", "cargo"] as const).map((value) => (
                <button key={value} className={chipClass} aria-pressed={filters.pantsType === value}
                  onClick={() => setFilters({ ...filters, pantsType: value })}>
                  {value === "all" ? "전체" : pantsTypes[value]}
                </button>
              ))}
            </div>
            <label className="flex items-start gap-2 border-t border-gray-100 pt-4 text-sm leading-6">
              <input type="checkbox" className="mt-1 size-4 shrink-0 accent-black" disabled={!hasKeyMeasurements}
                checked={filters.closeOnly} onChange={(event) => setFilters({ ...filters, closeOnly: event.target.checked })} />
              <span>허리 단면 ±{limitsCm.waist}cm, 총장 ±{limitsCm.length}cm 이내만 보기
                {!hasKeyMeasurements && <span className="ml-2 text-gray-500">허리와 총장을 입력하고 다시 검색하세요.</span>}
              </span>
            </label>
          </div>
          {matches.length === 0 && (
            <p role="status" className="py-10 text-center text-gray-600">조건에 맞는 사이즈가 없어요. 필터를 줄이거나 다른 바지를 등록해 보세요.</p>
          )}
          <div className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {matches.map(({ product, differences, score }, index) => (
              <article key={product.modelKey} className="min-w-0 rounded-2xl border border-gray-200 bg-white p-5">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                  <span className="text-gray-600">{String(index + 1).padStart(2, "0")}　{describePants(product)}</span>
                  <span className="rounded-lg bg-black px-3 py-2 text-white">FIT SCORE {score}점</span>
                </div>
                <p className="mt-5 text-xs text-gray-500 [overflow-wrap:anywhere]">
                  {product.origin === "sample" ? "예시" : product.origin === "seller" ? (product.sellerDataKind === "seller_provided" ? "판매자 제공 · 미검증" : "판매자 예시") : "직접 등록"} · {product.brand}
                </p>
                <h4 className="mt-1 text-lg font-bold [overflow-wrap:anywhere]">{product.name}</h4>
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-1">
                  <strong className="text-black [overflow-wrap:anywhere]">
                    {product.sizeLabel ? "비교 사이즈 " + product.sizeLabel : "표기 사이즈 미등록"}
                  </strong>
                  {product.price >= 0 && <span className="text-sm">{formatPrice(product.price)}</span>}
                </div>
                <table className="mt-4 w-full border-t border-gray-100 text-right text-sm tabular-nums">
                  <thead className="text-xs text-gray-500">
                    <tr><th className="py-3 text-left">부위 ({unit})</th><th>기준</th><th>상품</th><th>차이</th></tr>
                  </thead>
                  <tbody>
                    {measurementFields.map(({ key, label }) => {
                      const difference = differences[key];
                      const base = successful.measurementsCm[key];
                      if (difference === undefined || base === undefined) return null;
                      return (
                        <tr key={key}>
                          <th className="py-1 text-left font-normal text-gray-600">{label}</th>
                          <td className="text-gray-500">{formatMeasurementCm(base, unit)}</td>
                          <td>{formatMeasurementCm(product.measurements[key], unit)}</td>
                          <td className="font-semibold">{displayDifference(difference, unit)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {product.origin !== "local" && <Link className="mt-4 inline-block text-sm underline" href={`/my-fit/feedback?product=${encodeURIComponent(product.modelKey)}&size=${encodeURIComponent(product.optionKey)}`}>착용 결과 기록</Link>}
                {hasKeyMeasurements && !meetsLimits(matches[index]) && (
                  <p className="mt-3 text-xs font-semibold text-amber-800">허리 또는 총장 차이가 필터 범위를 넘어요.</p>
                )}
              </article>
            ))}
          </div>
          <p className="mt-4 text-sm leading-6 text-gray-600">
            +는 기준보다 크거나 긴 부위, −는 작거나 짧은 부위입니다. FIT SCORE는 입력한 부위의 실측 유사도입니다.
            예시 상품은 테스트용 가상 데이터입니다.
          </p>
        </section>
      )}

      <section id="register" aria-labelledby="register-title" className="mx-auto mt-12 max-w-7xl px-6">
        <div className="rounded-2xl border border-gray-200 bg-white p-6 md:p-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-2xl font-bold" id="register-title">상품 직접 등록</h3>
            <Link className="text-sm text-black underline underline-offset-4" href="/seller/import">기존 CSV 미리보기</Link>
            <Link className="ml-3 text-sm text-black underline underline-offset-4" href="/seller/catalog">판매자 실측 카탈로그</Link>
          </div>
          <p className="mt-2 text-sm leading-6 text-gray-600">
            등록한 바지는 이 브라우저에 저장됩니다. 미분류 상품은 해당 필터가 전체일 때만 표시됩니다.
          </p>
          <div ref={registrationFields} className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <label className="min-w-0">
              <span className={fieldLabel}>브랜드명</span>
              <input type="text" placeholder="예: 무신사 스탠다드" value={newProduct.brand} disabled={isRegistering}
                onChange={(e) => setNewProduct({ ...newProduct, brand: e.target.value })} className={inputClass} />
            </label>
            <label className="min-w-0">
              <span className={fieldLabel}>상품명</span>
              <input type="text" placeholder="예: 와이드 치노 팬츠" value={newProduct.name} disabled={isRegistering}
                onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })} className={inputClass} />
            </label>
            <label className="min-w-0">
              <span className={fieldLabel}>가격 (원)</span>
              <input ref={registrationPriceField} type="number" min="0" step="any" placeholder="예: 59000"
                value={newProduct.price} disabled={isRegistering}
                onChange={(e) => setNewProduct({ ...newProduct, price: e.target.value })} className={inputClass} />
            </label>
            <label className="min-w-0">
              <span className={fieldLabel}>상품 대상</span>
              <select className={inputClass} value={newProduct.audience} disabled={isRegistering}
                onChange={(e) => setNewProduct({ ...newProduct, audience: e.target.value as Audience | "" })}>
                <option value="">미분류</option>
                {Object.entries(audiences).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label className="min-w-0">
              <span className={fieldLabel}>바지 종류</span>
              <select className={inputClass} value={newProduct.pantsType} disabled={isRegistering}
                onChange={(e) => setNewProduct({ ...newProduct, pantsType: e.target.value as PantsType | "" })}>
                <option value="">미분류</option>
                {Object.entries(pantsTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            {newProduct.sizes.map((size, index) => (
              <fieldset key={size.rowId} disabled={isRegistering} className="col-span-full min-w-0 border-t border-gray-200 pt-4">
                <legend className="sr-only">{index + 1}번째 사이즈 실측</legend>
                <div className="mb-5 flex items-end justify-between gap-4">
                  <label className="min-w-0 flex-1 sm:max-w-xs">
                    <span className={fieldLabel}>
                      {newProduct.sizes.length === 1 ? "표기 사이즈 (선택)" : `표기 사이즈 ${index + 1}`}
                    </span>
                    <input type="text" placeholder="예: M, 30 롱" value={size.sizeLabel}
                      onChange={(event) => changeSize(size.rowId, "sizeLabel", event.target.value)} className={inputClass} />
                  </label>
                  {newProduct.sizes.length > 1 && (
                    <button type="button" className="py-3 text-sm underline underline-offset-4"
                      aria-label={`${index + 1}번째 사이즈 입력 삭제`} onClick={() => removeSize(size.rowId)}>
                      사이즈 삭제
                    </button>
                  )}
                </div>
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {measurementFields.map(({ key, label }) => (
                    <label key={key} className="min-w-0">
                      <span className={fieldLabel}>{label} (cm)</span>
                      <input type="number" inputMode="decimal" step="any" min="0" placeholder="실측 사이즈"
                        value={size[key]} onChange={(event) => changeSize(size.rowId, key, event.target.value)} className={inputClass} />
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-4">
            <button type="button" onClick={addSize} disabled={isRegistering}
              className="rounded-xl border border-gray-200 px-4 py-3 text-sm font-semibold hover:bg-gray-50 disabled:opacity-50">
              사이즈 추가
            </button>
            <p className="text-sm leading-6 text-gray-600">
              바지를 평평하게 펼쳐 사이즈별로 6개 부위를 cm로 입력해 주세요.
            </p>
          </div>
          {registrationIssue && (
            <div role="alert" data-error-kind={registrationIssue.kind} className="mt-4 rounded-lg bg-red-50 p-4 text-sm text-red-700">
              {registrationIssue.message}
            </div>
          )}
          <div className="mt-6 flex gap-3">
            <button type="button" onClick={handleAddProduct} disabled={isRegistering || storageSnapshot.status !== "ready"}
              className="flex-1 rounded-xl bg-black px-3 py-4 font-bold text-white hover:bg-gray-800 disabled:opacity-50">
              상품 등록하기
            </button>
            <button type="button" aria-label="상품 등록 초기화" onClick={handleRegistrationReset} disabled={isRegistering}
              className="rounded-xl border border-gray-200 px-5 py-4 font-semibold hover:bg-gray-50 disabled:opacity-50">
              초기화
            </button>
          </div>
        </div>
      </section>
      {/* Footer */}
      <footer className="mt-20 border-t border-gray-200 bg-white">
        <div className="mx-auto max-w-7xl px-6 py-10">
          <h2 className="text-xl font-black tracking-tight">
            FITMATCH
          </h2>

          <p className="mt-3 text-sm text-gray-400">
            Find your fit, everywhere.
          </p>
        </div>
      </footer>
    </main>
  );
}
