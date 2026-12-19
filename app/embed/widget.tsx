"use client";

import { useState } from "react";
import { readFitProfile, profileSearchInputs } from "../../lib/fit-profile/profile";
import { useSearchParams } from "next/navigation";
import { getEmbedProduct, recommendEmbedSize } from "../../lib/embed/recommendation";
import { demoInputs, demoValues } from "../../lib/embed/demo";
import { createSearchInput, type SearchInputs } from "../../lib/product-search";
import { productMeasurementKeys, type MeasurementKey } from "../../lib/product-storage";

const labels: Record<MeasurementKey, string> = {
  waist: "허리 단면", hip: "엉덩이 단면", thigh: "허벅지 단면",
  rise: "밑위", hem: "밑단 단면", length: "총장",
};
const empty = { waist: "", hip: "", thigh: "", rise: "", hem: "", length: "" };
const example = demoValues;

export default function FitWidget() {
  const params = useSearchParams();
  const key = params.get("product");
  const showExample = params.get("example") === "1";
  const model = getEmbedProduct(key);
  if (!model) return <main className="p-4 text-sm" role="alert">등록된 상품을 찾을 수 없습니다. 상품 식별자를 확인해 주세요.</main>;
  return <SizeForm key={model.modelKey + (showExample ? ":example" : "")} model={model} showExample={showExample} />;
}

function SizeForm({ model, showExample }: { model: NonNullable<ReturnType<typeof getEmbedProduct>>; showExample: boolean }) {
  const [values, setValues] = useState(showExample ? example : empty);
  const [profileFeedback, setProfileFeedback] = useState(showExample ? "합성 예시 치수로 비교한 결과입니다. 원하는 치수로 수정할 수 있습니다." : "");
  function loadFitProfile() {
    try {
      const profile = profileSearchInputs(readFitProfile(window.localStorage));
      if (!profile) { setProfileFeedback("저장된 내 핏이 없거나 이 쇼핑몰에서는 읽을 수 없습니다. FITMATCH에서 프로필을 등록하거나 직접 입력하세요."); return; }
      setValues(Object.fromEntries(productMeasurementKeys.map((key) => [key, profile[key]?.raw ?? ""])) as typeof empty);
      setResult(null);
      setProfileFeedback("저장한 실제 바지 실측을 불러왔습니다.");
    } catch { setProfileFeedback("브라우저에서 프로필을 읽을 수 없습니다."); }
  }
  const [result, setResult] = useState<ReturnType<typeof recommendEmbedSize> | null>(() => showExample ? recommendEmbedSize(model.modelKey, demoInputs) : null);
  function update(key: MeasurementKey, value: string) {
    setValues((old) => ({ ...old, [key]: value }));
    setProfileFeedback("");
    setResult(null);
  }
  const best = result?.status === "success" ? result.results[0] : undefined;
  return (
    <main className="mx-auto w-full max-w-lg bg-white p-4 text-neutral-900 sm:p-5" lang="ko">
      <div className="mb-4 border-b border-neutral-200 pb-3">
        <p className="text-xs font-semibold tracking-wide text-neutral-500">FITMATCH · 데모</p>
        <h1 className="mt-1 text-xl font-bold">나에게 맞는 사이즈 찾기</h1>
        <p className="mt-1 text-sm">{model.brand} · {model.name}</p>
      </div>
      <p className="mb-3 text-sm text-neutral-600">잘 맞는 바지의 실측을 cm로 입력하세요. 허리·엉덩이·허벅지·밑단은 단면 기준입니다.</p>
      <form onSubmit={(event) => {
        event.preventDefault();
        const inputs: SearchInputs = Object.fromEntries(productMeasurementKeys.map((key) => [key, createSearchInput(values[key], "cm")]));
        setResult(recommendEmbedSize(model.modelKey, inputs));
      }}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {productMeasurementKeys.map((key) => <label key={key} className="block text-xs font-medium text-neutral-700">
            {labels[key]} (cm)
            <input className="mt-1 w-full min-w-0 rounded-md border border-neutral-300 px-2 py-2" type="number" min="0.1" step="any" inputMode="decimal" value={values[key]} onChange={(e) => update(key, e.target.value)} />
          </label>)}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="rounded-md border border-neutral-300 px-3 py-2 text-sm font-semibold" onClick={loadFitProfile}>내 핏 불러오기</button>
          <button type="button" className="rounded-md border border-neutral-300 px-3 py-2 text-sm" onClick={() => { setValues(example); setResult(null); setProfileFeedback("합성 예시 치수입니다."); }}>예시 입력</button>
          <button type="button" className="rounded-md border border-neutral-300 px-3 py-2 text-sm" onClick={() => { setValues(empty); setResult(null); setProfileFeedback(""); }}>초기화</button>
          <button type="submit" className="flex-1 rounded-md bg-neutral-900 px-4 py-2 text-sm font-semibold text-white">사이즈 비교</button>
        </div>
      </form>
      {profileFeedback && <p role="status" className="mt-2 text-xs text-neutral-600">{profileFeedback}</p>}
      <div aria-live="polite">
        {result?.status === "error" && <p className="mt-3 text-sm text-red-700" role="alert">3개 이상의 올바른 실측값을 입력해 주세요.</p>}
        {best && result?.status === "success" && <section className="mt-4 rounded-lg border border-neutral-200 p-3">
          <p className="text-xs text-neutral-600">입력한 {Object.keys(result.measurementsCm).length}개 치수 기준 가장 유사한 사이즈</p>
          <p className="mt-1 text-2xl font-bold">{best.product.sizeLabel} <span className="text-base font-medium">· {best.score}점</span></p>
          <dl className="mt-2 grid grid-cols-2 gap-1 text-sm">
            {productMeasurementKeys.filter((key) => best.differences[key] !== undefined).map((key) => <div key={key} className="flex flex-wrap justify-between gap-1"><dt>{labels[key]}</dt><dd>{best.differences[key]! > 0 ? "+" : ""}{best.differences[key]!.toFixed(1)} cm</dd></div>)}
          </dl>
          <p className="mt-3 text-xs font-semibold">다른 사이즈 비교</p>
          <ul className="mt-1 divide-y divide-neutral-100 text-sm">
            {result.results.map((item) => <li key={item.product.optionKey} className="flex justify-between py-1"><span>{item.product.sizeLabel}{item === best ? " (추천)" : ""}</span><span>{item.score}점</span></li>)}
          </ul>
          <a className="mt-3 inline-block text-sm underline" href={`/my-fit/feedback?product=${encodeURIComponent(best.product.modelKey)}&size=${encodeURIComponent(best.product.optionKey)}`}>착용 결과 기록</a>
        </section>}
      </div>
      <p className="mt-3 text-xs leading-relaxed text-neutral-500">{"dataKind" in model && model.dataKind === "seller_provided" ? "판매자가 제공한 치수입니다. 착용 정확도는 검증되지 않았습니다." : "합성 상품으로 검증하는 데모입니다."} 점수는 입력한 의류 실측의 유사도이며, 실제 착용 적합성을 보장하지 않습니다. 비교에 입력한 치수는 이 화면에서만 계산하며, 저장된 프로필을 불러올 수 있습니다.</p>
    </main>
  );
}
