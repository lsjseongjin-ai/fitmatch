"use client";

import Link from "next/link";
import { useRef, useState, useSyncExternalStore } from "react";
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
  isValidRegistrationPrice,
  productMeasurementKeys,
  type MeasurementKey,
  type Product,
} from "../lib/product-storage";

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

const emptyRegistrationForm = {
  name: "",
  brand: "",
  price: "",
  waist: "",
  hip: "",
  thigh: "",
  rise: "",
  hem: "",
  length: "",
};

const measurementFields: {
  key: MeasurementKey;
  label: string;
  description: string;
}[] = [
  { key: "waist", label: "허리", description: "Waist" },
  { key: "hip", label: "엉덩이", description: "Hip" },
  { key: "thigh", label: "허벅지", description: "Thigh" },
  { key: "rise", label: "밑위", description: "Rise" },
  { key: "hem", label: "밑단", description: "Hem" },
  { key: "length", label: "총장", description: "Length" },
];

// 테스트용 가상 상품 데이터
const products: Product[] = [
  {
    id: 1,
    name: "Relaxed Straight Denim",
    brand: "FITMATCH LAB",
    price: 59000,
    measurements: {
      waist: 40,
      hip: 52,
      thigh: 32,
      rise: 31,
      hem: 23,
      length: 104,
    },
  },
  {
    id: 2,
    name: "Vintage Wide Denim",
    brand: "FITMATCH LAB",
    price: 69000,
    measurements: {
      waist: 41,
      hip: 54,
      thigh: 34,
      rise: 30,
      hem: 24,
      length: 105,
    },
  },
  {
    id: 3,
    name: "Classic Straight Pants",
    brand: "FITMATCH LAB",
    price: 49000,
    measurements: {
      waist: 39,
      hip: 51,
      thigh: 31,
      rise: 32,
      hem: 22,
      length: 102,
    },
  },
  {
    id: 4,
    name: "Wide Chino Pants",
    brand: "FITMATCH LAB",
    price: 79000,
    measurements: {
      waist: 42,
      hip: 56,
      thigh: 35,
      rise: 33,
      hem: 25,
      length: 106,
    },
  },
  {
    id: 5,
    name: "Minimal Slacks",
    brand: "FITMATCH LAB",
    price: 65000,
    measurements: {
      waist: 40,
      hip: 53,
      thigh: 33,
      rise: 29,
      hem: 21,
      length: 103,
    },
  },
  {
    id: 6,
    name: "Loose Fit Cargo",
    brand: "FITMATCH LAB",
    price: 85000,
    measurements: {
      waist: 39,
      hip: 55,
      thigh: 35,
      rise: 32,
      hem: 24,
      length: 104,
    },
  },
  {
    id: 7,
    name: "Basic Straight Denim",
    brand: "FITMATCH LAB",
    price: 55000,
    measurements: {
      waist: 41,
      hip: 52,
      thigh: 32,
      rise: 31,
      hem: 23,
      length: 103,
    },
  },
  {
    id: 8,
    name: "Slim Straight Pants",
    brand: "FITMATCH LAB",
    price: 45000,
    measurements: {
      waist: 38,
      hip: 50,
      thigh: 33,
      rise: 30,
      hem: 22,
      length: 101,
    },
  },
  {
    id: 9,
    name: "Heavy Wide Denim",
    brand: "FITMATCH LAB",
    price: 89000,
    measurements: {
      waist: 40,
      hip: 55,
      thigh: 34,
      rise: 32,
      hem: 25,
      length: 107,
    },
  },
  {
    id: 10,
    name: "Semi Wide Trousers",
    brand: "FITMATCH LAB",
    price: 72000,
    measurements: {
      waist: 42,
      hip: 53,
      thigh: 32,
      rise: 30,
      hem: 24,
      length: 104,
    },
  },
];

function formatPrice(price: number) {
  return price.toLocaleString("ko-KR") + "원";
}

export default function Home() {
  const [unit, setUnit] = useState<Unit>("cm");
  const [inputs, setInputs] = useState<SearchInputs>({});

  const searchFields = useRef<HTMLDivElement>(null);
  const [searchAttempt, setSearchAttempt] = useState<SearchAttempt | null>(null);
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
  const customProducts = storageSnapshot.products;
  const registrationIssue: RegistrationError | null = storageSnapshot.status === "blocked"
    ? { kind: "storage", message: productStorageErrors[storageSnapshot.reason] }
    : registrationError;

  // 상품 등록 폼
  const [newProduct, setNewProduct] = useState(emptyRegistrationForm);

  function handleInputChange(
    key: MeasurementKey,
    value: string
  ) {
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

    const measurements: Record<MeasurementKey, number> = {
      waist: Number(newProduct.waist),
      hip: Number(newProduct.hip),
      thigh: Number(newProduct.thigh),
      rise: Number(newProduct.rise),
      hem: Number(newProduct.hem),
      length: Number(newProduct.length),
    };
    const invalid = productMeasurementKeys.some(
      (key) => !Number.isFinite(measurements[key]) || measurements[key] <= 0
    );
    if (invalid) {
      setRegistrationError({ kind: "validation", message: "모든 실측값을 0보다 큰 숫자로 입력해주세요." });
      return;
    }

    registrationPending.current = true;
    setIsRegistering(true);
    setRegistrationError(null);
    try {
      const result = await productStore.addProduct({
        name: newProduct.name.trim(),
        brand: newProduct.brand.trim(),
        price,
        measurements,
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

  function handleSearch() {
    // A number field can have an empty value while containing an incomplete number.
    const hasBadInput = Array.from(searchFields.current?.querySelectorAll("input") ?? [])
      .some((input) => input.validity.badInput);
    if (hasBadInput) {
      setSearchAttempt({ status: "error", reason: "invalid_measurement" });
      return;
    }

    setSearchAttempt(searchProducts(inputs, [...products, ...customProducts]));
  }

  function handleReset() {
    searchFields.current?.querySelectorAll("input").forEach((input) => {
      if (input.validity.badInput) input.value = "";
    });
    setInputs({});
    setSearchAttempt(null);
  }

  return (
    <main className="min-h-screen bg-[#f8f8f8] text-black">
      {/* Header */}
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
          <h1 className="text-2xl font-black tracking-tight">
            FITMATCH
          </h1>

          <nav className="hidden gap-8 text-sm font-medium md:flex">
            <a href="#" className="hover:text-gray-500">
              사이즈 검색
            </a>
            <a href="#" className="hover:text-gray-500">
              브랜드
            </a>
            <a href="#" className="hover:text-gray-500">
              ABOUT
            </a>
          </nav>

          <div className="flex items-center gap-3 sm:gap-5">
            <Link href="/my-fit" className="whitespace-nowrap text-sm font-semibold hover:text-gray-500">
              MY FIT
            </Link>
            <button className="rounded-full border border-black px-5 py-2 text-sm">
              로그인
            </button>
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
            마음에 드는 옷의 실측 사이즈를 입력하면
            다른 브랜드의 비슷한 핏을 찾아드립니다.
          </p>
        </div>
      </section>

      {/* Input */}
      <section className="mx-auto max-w-7xl px-6">
        <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm md:p-10">
          <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-2xl font-bold">
                기준 상품 사이즈 입력
              </h3>

              <p className="mt-2 text-sm text-gray-500">
                평소 잘 맞는 바지의 실측 사이즈를 입력해주세요.
              </p>
            </div>

            <div className="flex rounded-lg bg-gray-100 p-1">
              <button
                onClick={() => setUnit("cm")}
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

          <div ref={searchFields} className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {measurementFields.map((field) => (
              <div key={field.key}>
                <label className="mb-2 block text-sm font-semibold">
                  {field.label}
                  <span className="ml-2 text-xs font-normal text-gray-400">
                    {field.description}
                  </span>
                </label>

                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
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
            옷을 평평하게 놓고 측정한 단면 기준입니다.
            허리둘레로 측정한 경우 단면 사이즈로 환산해주세요.
            모든 항목을 입력할 필요는 없으며 최소 3개 이상
            입력하면 검색할 수 있습니다.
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
{/* Product Registration */}
<section className="mx-auto max-w-7xl px-6 pt-12">
  <div className="rounded-2xl border border-gray-200 bg-white p-6 md:p-10">
    <div className="mb-8">
      <p className="mb-2 text-sm font-semibold tracking-widest text-gray-400">
        PRODUCT DATABASE
      </p>

      <h3 className="text-2xl font-bold">
        상품 직접 등록
      </h3>

      <p className="mt-2 text-sm text-gray-500">
        상품 정보를 등록하면 FITMATCH 검색 데이터에 추가됩니다.
      </p>
    </div>

    <div ref={registrationFields} className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {/* 브랜드 */}
      <div>
        <label className="mb-2 block text-sm font-semibold">
          브랜드명
        </label>

        <input
          type="text"
          placeholder="예: 무신사 스탠다드"
          value={newProduct.brand}
          disabled={isRegistering}
          onChange={(e) =>
            setNewProduct({
              ...newProduct,
              brand: e.target.value,
            })
          }
          className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 outline-none focus:border-black"
        />
      </div>

      {/* 상품명 */}
      <div>
        <label className="mb-2 block text-sm font-semibold">
          상품명
        </label>

        <input
          type="text"
          placeholder="예: 와이드 데님 팬츠"
          value={newProduct.name}
          disabled={isRegistering}
          onChange={(e) =>
            setNewProduct({
              ...newProduct,
              name: e.target.value,
            })
          }
          className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 outline-none focus:border-black"
        />
      </div>

      {/* 가격 */}
      <div>
        <label className="mb-2 block text-sm font-semibold">
          가격
        </label>

        <input
          ref={registrationPriceField}
          type="number"
          min="0"
          placeholder="예: 59000"
          value={newProduct.price}
          disabled={isRegistering}
          onChange={(e) =>
            setNewProduct({
              ...newProduct,
              price: e.target.value,
            })
          }
          className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 outline-none focus:border-black"
        />
      </div>

      {/* 실측 입력 */}
      {measurementFields.map((field) => (
        <div key={field.key}>
          <label className="mb-2 block text-sm font-semibold">
            {field.label}
            <span className="ml-2 text-xs font-normal text-gray-400">
              {field.description}
            </span>
          </label>

          <div className="relative">
            <input
              type="number"
              step="0.1"
              min="0"
              placeholder="실측 사이즈"
              value={newProduct[field.key]}
              disabled={isRegistering}
              onChange={(e) =>
                setNewProduct({
                  ...newProduct,
                  [field.key]: e.target.value,
                })
              }
              className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 pr-12 outline-none focus:border-black"
            />

            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm text-gray-400">
              cm
            </span>
          </div>
        </div>
      ))}
    </div>

    <div className="mt-6 rounded-xl bg-gray-50 p-4 text-sm text-gray-500">
      상품 등록 실측값은 CM 단위이며, 옷을 평평하게 놓고 측정한
      단면 기준입니다.
    </div>

    {registrationIssue && (
      <div role="alert" data-error-kind={registrationIssue.kind} className="mt-4 rounded-lg bg-red-50 p-4 text-sm text-red-600">
        {registrationIssue.message}
      </div>
    )}

    <div className="mt-6 flex gap-3">
      <button
        type="button"
        onClick={handleAddProduct}
        disabled={isRegistering || storageSnapshot.status !== "ready"}
        className="flex-1 rounded-xl bg-black py-4 font-semibold text-white transition hover:bg-gray-800"
      >
        상품 등록하기
      </button>

      <button
        type="button"
        aria-label="상품 등록 초기화"
        onClick={handleRegistrationReset}
        disabled={isRegistering}
        className="rounded-xl border border-gray-200 px-4 py-4 font-semibold transition hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50 sm:px-8"
      >
        초기화
      </button>
    </div>
  </div>
</section>
      {/* Results */}
      {searchAttempt?.status === "success" && (
        <section className="mx-auto max-w-7xl px-6 py-16">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="mb-2 text-sm font-semibold text-gray-500">
                SEARCH RESULTS
              </p>

              <h3 className="text-3xl font-bold">
                비슷한 핏의 상품
              </h3>
            </div>

            <p className="text-sm text-gray-500">
              총 {searchAttempt.results.length}개 상품 · 마지막 검색 기준
              {hasSearchInputChanges(searchAttempt, inputs) &&
                " · 변경한 입력값을 적용하려면 다시 검색해 주세요."}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {searchAttempt.results.map((result, index) => (
              <div
                key={result.product.id}
                className="overflow-hidden rounded-2xl border border-gray-200 bg-white"
              >
                {/* Product image placeholder */}
                <div className="flex h-56 items-center justify-center bg-gray-100">
                  <div className="text-center">
                    <p className="text-5xl font-light text-gray-300">
                      {String(index + 1).padStart(2, "0")}
                    </p>
                    <p className="mt-2 text-xs tracking-widest text-gray-400">
                      PRODUCT IMAGE
                    </p>
                  </div>
                </div>

                <div className="p-5">
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-gray-400">
                        {result.product.brand}
                      </p>

                      <h4 className="mt-1 font-semibold">
                        {result.product.name}
                      </h4>

                      <p className="mt-2 text-sm text-gray-500">
                        {formatPrice(result.product.price)}
                      </p>
                    </div>

                    <div className="rounded-xl bg-black px-3 py-2 text-center text-white">
                      <p className="text-xs text-gray-300">
                        FIT SCORE
                      </p>

                      <p className="text-xl font-bold">
                        {result.score}
                      </p>
                    </div>
                  </div>

                  <div className="border-t border-gray-100 pt-4">
                    <p className="mb-3 text-sm font-semibold">
                      실측 비교
                    </p>

                    <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                      {measurementFields.map((field) => {
                        const difference = result.differences[field.key];
                        if (difference === undefined) return null;

                        return (
                          <div
                            key={field.key}
                            className="flex justify-between text-sm"
                          >
                            <span className="text-gray-500">
                              {field.label}
                            </span>

                            <span className="font-medium">
                              {formatMeasurementCm(result.product.measurements[field.key], unit)}
                              <span
                                className={`ml-2 ${
                                  difference === 0
                                    ? "text-gray-400"
                                    : difference > 0
                                    ? "text-blue-500"
                                    : "text-red-500"
                                }`}
                              >
                                {difference === 0
                                  ? "0"
                                  : `${
                                      difference > 0 ? "+" : ""
                                    }${formatMeasurementCm(difference, unit)}`}
                              </span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <p className="mt-8 text-center text-xs leading-6 text-gray-400">
            FIT SCORE는 입력한 치수의 차이와 가중치를 기반으로 계산한
            초기 알고리즘 결과이며 실제 착용감이나 상품 정보를 보장하지 않습니다.
            현재 표시되는 상품은 기능 테스트용 가상 데이터입니다.
          </p>
        </section>
      )}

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
